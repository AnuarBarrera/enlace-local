import { MockProvider } from '../_shared/payments/mock.ts';
import { PeyError, type PaymentProvider } from '../_shared/payments/types.ts';
import { PeyProvider } from '../_shared/payments/pey.ts';
import { callerId, json, preflight, serviceClient } from '../_shared/http.ts';

const QR_TTL_SECONDS = 600;
const PUSH_TTL_SECONDS = 360;
const RECONCILABLE = ['awaiting_payment', 'reconciliation_required', 'expired'];

function isLive(): boolean {
  return Deno.env.get('PAYMENTS_MODE') === 'live';
}

function makeProvider(environment: string): PaymentProvider {
  if (environment === 'live') return new PeyProvider({ apiKey: Deno.env.get('PEY_API_KEY') ?? '', fetch });
  return new MockProvider();
}

// deno-lint-ignore no-explicit-any
type Db = any;

async function loadOrder(db: Db, orderId: string) {
  const { data } = await db
    .from('orders')
    .select('id, buyer_id, supplier_id')
    .eq('id', orderId)
    .maybeSingle();
  return data as { id: string; buyer_id: string; supplier_id: string } | null;
}

async function isCarrierOf(db: Db, orderId: string, userId: string): Promise<boolean> {
  const { data } = await db
    .from('deliveries')
    .select('order_id')
    .eq('order_id', orderId)
    .eq('carrier_id', userId)
    .maybeSingle();
  return !!data;
}

async function loadRequests(db: Db, orderId: string) {
  const { data, error } = await db.from('payment_requests').select('*').eq('order_id', orderId);
  if (error) throw new Error('payment_requests read failed');
  return data ?? [];
}

async function loadAccount(db: Db, accountId: string) {
  const { data } = await db
    .from('payment_accounts')
    .select('id, external_account_id, status, environment')
    .eq('id', accountId)
    .maybeSingle();
  return data as { id: string; external_account_id: string | null; status: string; environment: string } | null;
}

async function isParticipant(db: Db, order: { buyer_id: string; supplier_id: string; id: string }, userId: string) {
  return order.buyer_id === userId || order.supplier_id === userId || (await isCarrierOf(db, order.id, userId));
}

async function createCharges(
  db: Db,
  userId: string,
  orderId: string,
  paymentRequestId?: string,
  method: string = 'qr',
  phone?: string,
) {
  const order = await loadOrder(db, orderId);
  if (!order) return json({ error: 'Pedido no encontrado' }, 404);
  if (!(await isParticipant(db, order, userId))) return json({ error: 'Sin acceso a este pedido' }, 403);
  if (method !== 'qr' && method !== 'push') return json({ error: 'Método inválido' }, 400);
  if (method === 'push' && !/^[0-9]{10}$/.test(phone ?? '')) {
    return json({ error: 'Teléfono inválido: se requieren 10 dígitos' }, 400);
  }

  let pending = (await loadRequests(db, orderId)).filter((r: any) => r.status === 'pending_creation');
  if (paymentRequestId) pending = pending.filter((r: any) => r.id === paymentRequestId);

  for (const req of pending) {
    if (req.environment === 'live' && !isLive()) {
      await db.rpc('set_payment_request_failed', { p_request_id: req.id, p_reason: 'live_disabled' });
      continue;
    }
    const provider = makeProvider(req.environment);
    const account = req.payment_account_id ? await loadAccount(db, req.payment_account_id) : null;
    if (!account || account.status !== 'active' || account.environment !== req.environment) {
      await db.rpc('set_payment_request_failed', { p_request_id: req.id, p_reason: 'account_not_active' });
      continue;
    }
    if (!account.external_account_id) {
      await db.rpc('set_payment_request_failed', { p_request_id: req.id, p_reason: 'account_not_linked' });
      continue;
    }
    try {
      const base = {
        paymentRequestId: req.id,
        orderId,
        kind: req.kind,
        amountCents: Number(req.amount_cents),
        bankAccountExternalId: account.external_account_id,
        concept: `Pedido ${orderId.slice(0, 8)} ${req.kind === 'goods' ? 'mercancia' : 'flete'}`,
      };
      let externalId: string;
      let qr: string | null = null;
      let ttl = QR_TTL_SECONDS;
      if (method === 'push') {
        externalId = (await provider.createPushCharge({ ...base, phone: phone as string })).externalRequestId;
        ttl = PUSH_TTL_SECONDS;
      } else {
        const charge = await provider.createCharge(base);
        externalId = charge.externalRequestId;
        qr = charge.qrString;
      }
      const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
      const { error } = await db.rpc('set_payment_request_created_m', {
        p_request_id: req.id,
        p_external_request_id: externalId,
        p_qr_string: qr,
        p_expires_at: expiresAt,
        p_method: method,
      });
      if (error) throw new Error('set_payment_request_created_m failed');
    } catch (err) {
      // A timeout or network error may have created the charge at Pey: flag it as uncertain.
      const uncertain =
        err instanceof PeyError && (err.type === 'TIMEOUT_UNCERTAIN' || err.type === 'NETWORK_ERROR');
      const reason = uncertain ? 'uncertain_creation' : 'provider_error';
      console.error(`create-charges failed request=${req.id} reason=${reason}`);
      await db.rpc('set_payment_request_failed', { p_request_id: req.id, p_reason: reason });
    }
  }

  return json({ requests: await loadRequests(db, orderId) });
}

async function reconcile(db: Db, userId: string, orderId: string) {
  const order = await loadOrder(db, orderId);
  if (!order) return json({ error: 'Pedido no encontrado' }, 404);
  if (!(await isParticipant(db, order, userId))) return json({ error: 'Sin acceso a este pedido' }, 403);

  if (isLive()) {
    const provider = makeProvider('live');
    const requests = (await loadRequests(db, orderId)).filter(
      (r: any) => r.external_request_id && r.environment === 'live' && RECONCILABLE.includes(r.status),
    );
    for (const req of requests) {
      const account = req.payment_account_id ? await loadAccount(db, req.payment_account_id) : null;
      try {
        const txs =
          req.method === 'push'
            ? [await provider.getTransaction(req.external_request_id)]
            : await provider.reconcileCharge(req.external_request_id);
        for (const tx of txs) {
          if (tx.status !== 'PAID') continue;
          const { error } = await db.rpc('record_payment_transaction', {
            p_provider: 'pey',
            p_environment: 'live',
            p_external_request_id: req.external_request_id,
            p_external_transaction_id: tx.id,
            p_bank_account_external_id: tx.bankAccountExternalId ?? account?.external_account_id ?? null,
            p_received_cents: tx.receivedCents,
            p_received_at: tx.receivedAt,
          });
          if (error) throw new Error('record_payment_transaction failed');
        }
      } catch (err) {
        console.error(`reconcile failed request=${req.id}: ${(err as Error).message}`);
      }
    }
  }

  return json({ requests: await loadRequests(db, orderId) });
}

async function mockPay(db: Db, userId: string, paymentRequestId: string, amountCents: unknown) {
  const { data: req } = await db
    .from('payment_requests')
    .select('*')
    .eq('id', paymentRequestId)
    .maybeSingle();
  if (!req) return json({ error: 'Solicitud de pago no encontrada' }, 404);

  if (req.environment !== 'mock') return json({ error: 'Pago simulado no permitido en solicitudes live' }, 403);
  const order = await loadOrder(db, req.order_id);
  if (!order || order.buyer_id !== userId) return json({ error: 'Solo el comprador puede simular el pago' }, 403);
  if (!req.external_request_id) {
    return json({ error: 'La solicitud no es un cobro simulado' }, 409);
  }

  const account = req.payment_account_id ? await loadAccount(db, req.payment_account_id) : null;
  const amount = amountCents === undefined || amountCents === null ? Number(req.amount_cents) : Number(amountCents);
  if (!Number.isInteger(amount) || amount <= 0) return json({ error: 'Monto inválido' }, 400);

  const { data, error } = await db.rpc('record_payment_transaction', {
    p_provider: 'mock',
    p_environment: 'mock',
    p_external_request_id: req.external_request_id,
    p_external_transaction_id: `mock-tx-${crypto.randomUUID()}`,
    p_bank_account_external_id: account?.external_account_id ?? null,
    p_received_cents: amount,
    p_received_at: new Date().toISOString(),
  });
  if (error) return json({ error: error.message }, 400);
  return json({ result: data });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const db = serviceClient();
  const userId = await callerId(req, db);
  if (!userId) return json({ error: 'No autenticado' }, 401);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'JSON inválido' }, 400);
  }

  try {
    switch (body?.action) {
      case 'create-charges':
        return await createCharges(
          db,
          userId,
          String(body.order_id ?? ''),
          body.payment_request_id ? String(body.payment_request_id) : undefined,
          body.method ? String(body.method) : 'qr',
          body.phone === undefined || body.phone === null ? undefined : String(body.phone),
        );
      case 'reconcile':
        return await reconcile(db, userId, String(body.order_id ?? ''));
      case 'mock-pay':
        return await mockPay(db, userId, String(body.payment_request_id ?? ''), body.amount_cents);
      default:
        return json({ error: 'Acción no soportada' }, 400);
    }
  } catch (err) {
    console.error(`payments internal error: ${(err as Error).message}`);
    return json({ error: 'Error interno' }, 500);
  }
});
