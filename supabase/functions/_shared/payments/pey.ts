import {
  OPERATOR_API_KEY_ACCOUNT,
  PeyError,
  type BankAccountInfo,
  type ChargeRequest,
  type ChargeResult,
  type PaymentProvider,
  type ProviderTransaction,
} from './types.ts';

export interface PeyOptions {
  apiKey: string;
  fetch: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}

const DEFAULT_BASE_URL = 'https://api.pey.mx';
const DEFAULT_TIMEOUT_MS = 15_000;
const QR_EXPIRATION_SECONDS = 600;
const PUSH_EXPIRATION_SECONDS = 360;
const PHONE_RE = /^[0-9]{10}$/;
const CONCEPT_MAX = 40;
const MAX_PAGES = 50;

/** Pesos (decimal) to integer cents, rounded to avoid float drift. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

function mapTransaction(item: any): ProviderTransaction {
  const baseOrAmount = item?.amountBreakdown?.base ?? item?.amount;
  return {
    id: String(item?.id),
    status: item?.status === 'PAID' ? 'PAID' : 'PENDING',
    amountCents: toCents(Number(item?.amount)),
    receivedCents: toCents(Number(baseOrAmount)),
    receivedAt: String(item?.paidAt ?? item?.createdAt ?? new Date().toISOString()),
    bankAccountExternalId: typeof item?.bankAccountId === 'string' ? item.bankAccountId : null,
  };
}

export class PeyProvider implements PaymentProvider {
  readonly name = 'pey' as const;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(opts: PeyOptions) {
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetch;
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Single attempt, no retries. Timeouts are reported as uncertain outcomes. */
  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: 'application/json',
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';

      let res: Response;
      try {
        res = await this.fetchImpl(this.baseUrl + path, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (err) {
        const aborted = (err as { name?: string })?.name === 'AbortError';
        throw new PeyError(0, aborted ? 'TIMEOUT_UNCERTAIN' : 'NETWORK_ERROR');
      }

      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = {};
      }
      const requestId = res.headers.get('x-request-id') ?? json?.requestId ?? null;

      if (!res.ok) {
        throw new PeyError(res.status, String(json?.type ?? json?.error ?? 'HTTP_ERROR'), requestId);
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  async createCharge(req: ChargeRequest): Promise<ChargeResult> {
    if (!req.bankAccountExternalId) {
      throw new Error('bankAccountId is required to create a CoDi QR');
    }
    // Excepción documentada (docs/desiciones.md): solo la cuenta propia del operador, ligada a la
    // API key, se cobra omitiendo bankAccountId. Debe pedirse explícitamente con el centinela;
    // nunca hay fallback implícito.
    const operatorAccount = req.bankAccountExternalId === OPERATOR_API_KEY_ACCOUNT;
    const resp = await this.request('POST', '/codi/qr', {
      amount: req.amountCents / 100,
      concept: req.concept.slice(0, CONCEPT_MAX),
      expiration: QR_EXPIRATION_SECONDS,
      ...(operatorAccount ? {} : { bankAccountId: req.bankAccountExternalId }),
      metadata: {
        payment_request_id: req.paymentRequestId,
        order_id: req.orderId,
        kind: req.kind,
      },
    });
    if (typeof resp?.id !== 'string' || typeof resp?.qrString !== 'string') {
      throw new PeyError(502, 'INVALID_RESPONSE');
    }
    return { externalRequestId: resp.id, qrString: resp.qrString };
  }

  async createPushCharge(req: ChargeRequest & { phone: string }): Promise<{ externalRequestId: string }> {
    if (!PHONE_RE.test(req.phone ?? '')) throw new PeyError(400, 'INVALID_PHONE');
    if (!req.bankAccountExternalId) {
      throw new Error('bankAccountId is required to create a CoDi push charge');
    }
    const operatorAccount = req.bankAccountExternalId === OPERATOR_API_KEY_ACCOUNT;
    const resp = await this.request('POST', '/codi/pn', {
      amount: req.amountCents / 100,
      phoneNumber: req.phone,
      concept: req.concept.slice(0, CONCEPT_MAX),
      expiration: PUSH_EXPIRATION_SECONDS,
      ...(operatorAccount ? {} : { bankAccountId: req.bankAccountExternalId }),
      metadata: {
        payment_request_id: req.paymentRequestId,
        order_id: req.orderId,
        kind: req.kind,
      },
    });
    if (typeof resp?.transactionId !== 'string') throw new PeyError(502, 'INVALID_RESPONSE');
    return { externalRequestId: resp.transactionId };
  }

  async reconcileCharge(externalRequestId: string): Promise<ProviderTransaction[]> {
    const out: ProviderTransaction[] = [];
    let nextToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = nextToken ? `?nextToken=${encodeURIComponent(nextToken)}` : '';
      const resp = await this.request(
        'GET',
        `/transaction/codi/qr/${encodeURIComponent(externalRequestId)}${qs}`,
      );
      for (const item of resp?.items ?? []) out.push(mapTransaction(item));
      nextToken = typeof resp?.nextToken === 'string' && resp.nextToken ? resp.nextToken : undefined;
      if (!nextToken) return out;
    }
    throw new PeyError(0, 'PAGINATION_LIMIT');
  }

  async getTransaction(externalTransactionId: string): Promise<ProviderTransaction> {
    const resp = await this.request('GET', `/transaction/${encodeURIComponent(externalTransactionId)}`);
    return mapTransaction(resp);
  }

  async getAccount(bankAccountId: string): Promise<BankAccountInfo> {
    const resp = await this.request('GET', `/bank-account/${encodeURIComponent(bankAccountId)}`);
    return { id: bankAccountId, codiStatus: String(resp?.codiStatus ?? '') };
  }
}
