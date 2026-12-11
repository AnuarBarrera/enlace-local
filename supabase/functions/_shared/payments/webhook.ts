// Pure webhook handler. Signature verification, persistence and Pey calls are injected.
import type { ProviderTransaction } from './types.ts';

export interface PeyWebhookDeps {
  /** Throws when the signature is invalid. */
  verify(rawBody: string, headers: Record<string, string>): void;
  /** Returns true the first time an event key is seen, false on replays. */
  insertEventOnce(eventKey: string): Promise<boolean>;
  /** Removes a claimed event so Pey's retry can be processed after a failure. */
  releaseEvent(eventKey: string): Promise<void>;
  provider: { getTransaction(id: string): Promise<ProviderTransaction> };
  recordTx(args: {
    externalRequestId: string;
    externalTransactionId: string;
    bankAccountExternalId: string | null;
    receivedCents: number;
    receivedAt: string;
  }): Promise<void>;
  activateAccount(bankAccountId: string): Promise<void>;
}

export interface PeyWebhookResult {
  status: number;
  reason?: string;
}

export async function handlePeyWebhook(
  deps: PeyWebhookDeps,
  rawBody: string,
  headers: Record<string, string>,
): Promise<PeyWebhookResult> {
  try {
    deps.verify(rawBody, headers);
  } catch {
    return { status: 401, reason: 'invalid_signature' };
  }

  const eventKey = headers['webhook-id'];
  if (!eventKey) return { status: 400, reason: 'missing_webhook_id' };

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400, reason: 'invalid_json' };
  }
  const type = payload?.type;
  const data = payload?.data ?? payload;

  if (type === 'codi.qr.payment_received') {
    const transactionId = data?.transactionId;
    const codiQrId = data?.codiQrId;
    if (typeof transactionId !== 'string' || typeof codiQrId !== 'string') {
      return { status: 400, reason: 'missing_fields' };
    }

    // Amounts and status come from the Pey API, never from the webhook payload.
    const tx = await deps.provider.getTransaction(transactionId);
    if (tx.status !== 'PAID') return { status: 409, reason: 'not_paid' };

    if (!(await deps.insertEventOnce(eventKey))) return { status: 200, reason: 'duplicate' };
    try {
      await deps.recordTx({
        externalRequestId: codiQrId,
        externalTransactionId: tx.id,
        bankAccountExternalId: tx.bankAccountExternalId,
        receivedCents: tx.receivedCents,
        receivedAt: tx.receivedAt,
      });
    } catch (err) {
      await deps.releaseEvent(eventKey);
      throw err;
    }
    return { status: 200 };
  }

  if (type === 'bank.account.updated') {
    const bankAccountId = data?.id ?? data?.bankAccountId;
    if (typeof bankAccountId !== 'string') return { status: 400, reason: 'missing_fields' };
    if (!(await deps.insertEventOnce(eventKey))) return { status: 200, reason: 'duplicate' };
    try {
      await deps.activateAccount(bankAccountId);
    } catch (err) {
      await deps.releaseEvent(eventKey);
      throw err;
    }
    return { status: 200 };
  }

  // Unknown event types are acknowledged so Pey does not retry them.
  await deps.insertEventOnce(eventKey);
  return { status: 200, reason: 'ignored' };
}
