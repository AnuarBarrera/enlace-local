// Pure TypeScript: no runtime or npm imports. Shared by Deno functions and Vitest.

/** Centinela explícito: cuenta CoDi propia del operador ligada a la API key (solo demo en vivo). */
export const OPERATOR_API_KEY_ACCOUNT = 'pey-api-key-operator-account';

export type PaymentKind = 'goods' | 'freight';
export type ProviderName = 'mock' | 'pey';

export interface ChargeRequest {
  paymentRequestId: string;
  orderId: string;
  kind: PaymentKind;
  amountCents: number;
  bankAccountExternalId: string;
  concept: string;
}

export interface ChargeResult {
  externalRequestId: string;
  qrString: string;
}

export interface ProviderTransaction {
  id: string;
  status: 'PENDING' | 'PAID';
  amountCents: number;
  receivedCents: number;
  receivedAt: string;
  bankAccountExternalId: string | null;
}

export interface BankAccountInfo {
  id: string;
  codiStatus: string;
}

export interface PaymentProvider {
  readonly name: ProviderName;
  createCharge(req: ChargeRequest): Promise<ChargeResult>;
  createPushCharge(req: ChargeRequest & { phone: string }): Promise<{ externalRequestId: string }>;
  reconcileCharge(externalRequestId: string): Promise<ProviderTransaction[]>;
  getTransaction(externalTransactionId: string): Promise<ProviderTransaction>;
  getAccount(bankAccountId: string): Promise<BankAccountInfo>;
}

export class PeyError extends Error {
  readonly status: number;
  readonly type: string;
  readonly requestId: string | null;

  constructor(status: number, type: string, requestId: string | null = null) {
    // The message never includes the response body (may contain PII).
    super(`Pey error ${type} (status ${status})`);
    this.name = 'PeyError';
    this.status = status;
    this.type = type;
    this.requestId = requestId;
  }
}
