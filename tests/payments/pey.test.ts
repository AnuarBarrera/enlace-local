import { describe, expect, it, vi } from 'vitest';
import { PeyProvider } from '../../supabase/functions/_shared/payments/pey.ts';
import { OPERATOR_API_KEY_ACCOUNT, PeyError } from '../../supabase/functions/_shared/payments/types.ts';

const charge = {
  paymentRequestId: 'pr-1',
  orderId: 'o-1',
  kind: 'goods' as const,
  amountCents: 1,
  bankAccountExternalId: 'BA01',
  concept: 'x'.repeat(60),
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('PeyProvider.createCharge', () => {
  it('sends the documented body with Bearer auth', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'IDC1', qrString: 'QR' }));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const result = await pey.createCharge(charge);

    expect(result).toEqual({ externalRequestId: 'IDC1', qrString: 'QR' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.pey.mx/codi/qr');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer KEY');
    const body = JSON.parse(init.body as string);
    expect(body.amount).toBe(0.01);
    expect(body.expiration).toBe(600);
    expect(body.bankAccountId).toBe('BA01');
    expect(body.concept.length).toBeLessThanOrEqual(40);
    expect(body.metadata).toEqual({ payment_request_id: 'pr-1', order_id: 'o-1', kind: 'goods' });
  });

  it('throws without calling the API when the bank account is missing', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    await expect(pey.createCharge({ ...charge, bankAccountExternalId: '' })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('omits bankAccountId only for the explicit operator account sentinel', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 'IDC2', qrString: 'QR2' }));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    await pey.createCharge({ ...charge, bankAccountExternalId: OPERATOR_API_KEY_ACCOUNT });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect('bankAccountId' in body).toBe(false);
    expect(body.amount).toBe(0.01);
  });

  it('429 is a single call that throws PeyError', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ type: 'RATE_LIMITED' }, 429));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const err = await pey.createCharge(charge).catch((e) => e);
    expect(err).toBeInstanceOf(PeyError);
    expect(err.status).toBe(429);
    expect(err.type).toBe('RATE_LIMITED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a timeout becomes TIMEOUT_UNCERTAIN', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch, timeoutMs: 10 });
    const err = await pey.createCharge(charge).catch((e) => e);
    expect(err).toBeInstanceOf(PeyError);
    expect(err.type).toBe('TIMEOUT_UNCERTAIN');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('PeyProvider.reconcileCharge', () => {
  it('follows nextToken until the last page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: 'T1', status: 'PAID', amount: 10 }], nextToken: 'NT' }))
      .mockResolvedValueOnce(jsonResponse({ items: [{ id: 'T2', status: 'PAID', amount: 20 }] }));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const txs = await pey.reconcileCharge('IDC1');

    expect(txs.map((t) => t.id)).toEqual(['T1', 'T2']);
    const second = (fetchMock.mock.calls[1] as unknown as [string])[0];
    expect(second).toContain('/transaction/codi/qr/IDC1?nextToken=NT');
  });

  it('uses amountBreakdown.base when present', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ items: [{ id: 'T1', status: 'PAID', amount: 100, amountBreakdown: { base: 99.5, fee: 0.5 } }] }),
    );
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const [tx] = await pey.reconcileCharge('IDC1');
    expect(tx.receivedCents).toBe(9950);
    expect(tx.amountCents).toBe(10000);
  });
});

describe('PeyProvider.createPushCharge', () => {
  const push = { ...charge, phone: '5512345678' };

  it('sends the exact /codi/pn body, omitting bankAccountId for the operator sentinel', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ transactionId: 'TX1', codiId: 'C1' }));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const r = await pey.createPushCharge({ ...push, bankAccountExternalId: OPERATOR_API_KEY_ACCOUNT });
    expect(r).toEqual({ externalRequestId: 'TX1' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.pey.mx/codi/pn');
    expect(JSON.parse(init.body as string)).toEqual({
      amount: 0.01,
      phoneNumber: '5512345678',
      concept: 'x'.repeat(40),
      expiration: 360,
      metadata: { payment_request_id: 'pr-1', order_id: 'o-1', kind: 'goods' },
    });
  });

  it('includes bankAccountId for a real account', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ transactionId: 'TX2' }));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    await pey.createPushCharge(push);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string).bankAccountId).toBe('BA01');
  });

  it('rejects an invalid phone with 400 without calling the API', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    const pey = new PeyProvider({ apiKey: 'KEY', fetch: fetchMock as unknown as typeof fetch });
    const err = await pey.createPushCharge({ ...push, phone: '123' }).catch((e) => e);
    expect(err).toBeInstanceOf(PeyError);
    expect(err.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
