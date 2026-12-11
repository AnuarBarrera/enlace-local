import { describe, expect, it, vi } from 'vitest';
import { handlePeyWebhook, type PeyWebhookDeps } from '../../supabase/functions/_shared/payments/webhook.ts';

const paymentPayload = JSON.stringify({
  type: 'codi.qr.payment_received',
  data: { codiQrId: 'IDC1', transactionId: 'TX1', amount: 999 },
});

function makeDeps(overrides: Partial<PeyWebhookDeps> = {}) {
  const seen = new Set<string>();
  const deps = {
    verify: vi.fn(),
    insertEventOnce: vi.fn(async (key: string) => {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
    releaseEvent: vi.fn(async () => {}),
    provider: {
      getTransaction: vi.fn(async (id: string) => ({
        id,
        status: 'PAID' as const,
        amountCents: 10000,
        receivedCents: 9950,
        receivedAt: '2026-12-11T10:00:00Z',
        bankAccountExternalId: 'BA01',
      })),
    },
    recordTx: vi.fn(async () => {}),
    activateAccount: vi.fn(async () => {}),
    ...overrides,
  } as unknown as PeyWebhookDeps & {
    verify: ReturnType<typeof vi.fn>;
    insertEventOnce: ReturnType<typeof vi.fn>;
    provider: { getTransaction: ReturnType<typeof vi.fn> };
    recordTx: ReturnType<typeof vi.fn>;
    activateAccount: ReturnType<typeof vi.fn>;
  };
  return deps;
}

describe('handlePeyWebhook', () => {
  it('invalid signature returns 401 and touches no state', async () => {
    const deps = makeDeps({
      verify: vi.fn(() => {
        throw new Error('bad signature');
      }),
    });
    const res = await handlePeyWebhook(deps, paymentPayload, { 'webhook-id': 'evt-1' });
    expect(res.status).toBe(401);
    expect(deps.insertEventOnce).not.toHaveBeenCalled();
    expect(deps.provider.getTransaction).not.toHaveBeenCalled();
    expect(deps.recordTx).not.toHaveBeenCalled();
    expect(deps.activateAccount).not.toHaveBeenCalled();
  });

  it('a replayed webhook-id is processed once', async () => {
    const deps = makeDeps();
    const headers = { 'webhook-id': 'evt-1' };
    expect((await handlePeyWebhook(deps, paymentPayload, headers)).status).toBe(200);
    const replay = await handlePeyWebhook(deps, paymentPayload, headers);
    expect(replay.status).toBe(200);
    expect(replay.reason).toBe('duplicate');
    expect(deps.recordTx).toHaveBeenCalledTimes(1);
  });

  it('records the amount from the API transaction, not from the payload', async () => {
    const deps = makeDeps();
    const res = await handlePeyWebhook(deps, paymentPayload, { 'webhook-id': 'evt-2' });
    expect(res.status).toBe(200);
    expect(deps.provider.getTransaction).toHaveBeenCalledWith('TX1');
    expect(deps.recordTx).toHaveBeenCalledWith(
      expect.objectContaining({
        externalRequestId: 'IDC1',
        externalTransactionId: 'TX1',
        receivedCents: 9950,
      }),
    );
  });

  it('activates the bank account on bank.account.updated', async () => {
    const deps = makeDeps();
    const body = JSON.stringify({ type: 'bank.account.updated', data: { id: 'BA01' } });
    const res = await handlePeyWebhook(deps, body, { 'webhook-id': 'evt-3' });
    expect(res.status).toBe(200);
    expect(deps.activateAccount).toHaveBeenCalledWith('BA01');
  });
});
