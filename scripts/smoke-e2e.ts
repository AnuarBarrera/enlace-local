// Prueba E2E del flujo completo contra el proyecto remoto, con 3 sesiones independientes y pagos MOCK.
// Uso: npx tsx scripts/smoke-e2e.ts
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env: Record<string, string> = {};
for (const f of ['.env', '.env.local']) {
  try {
    for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m && m[2]) env[m[1]] = m[2]; }
  } catch { /* opcional */ }
}
const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_PUBLISHABLE_KEY, pw = env.DEMO_PASSWORD;
const results: string[] = [];
let failed = false;
function check(name: string, ok: boolean, detail = '') { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failed = true; }

async function session(email: string): Promise<SupabaseClient> {
  const c = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: pw });
  if (error) throw new Error(`login ${email}: ${error.message}`);
  return c;
}
async function rpc(c: SupabaseClient, fn: string, args: object) { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; }
async function fnCall(c: SupabaseClient, body: object) { const { data, error } = await c.functions.invoke('payments', { body }); if (error) { const t = await (error as { context?: Response }).context?.text?.(); throw new Error(`payments ${JSON.stringify(body)}: ${error.message} ${t ?? ''}`); } return data; }
async function status(c: SupabaseClient, id: string) { const { data } = await c.from('orders').select('status').eq('id', id).single(); return data?.status; }

const sup = await session('proveedor@demo.local');
const buy = await session('comprador@demo.local');
const car = await session('transportista@demo.local');

const { data: prods } = await buy.from('products').select('id,title,price_cents,min_qty').eq('title', 'Caja de cartón 40x30x30');
const product = prods![0];
const orderId = await rpc(buy, 'create_order', { p_product_id: product.id, p_qty: 10, p_dropoff_zone: 'León Centro', p_address: 'Calle Madero 123, Centro, León' }) as string;
const { data: ord } = await buy.from('orders').select('goods_total_cents').eq('id', orderId).single();
check('precio congelado en servidor (10 x $20 = $200)', ord?.goods_total_cents === 20000, String(ord?.goods_total_cents));

check('transportista no ve el pedido antes de asignación', ((await car.from('orders').select('id').eq('id', orderId)).data ?? []).length === 0);
const addrErr = (await car.rpc('get_order_address', { p_order_id: orderId })).error;
check('transportista no ve la dirección antes de asignación', !!addrErr);
check('comprador no puede aceptar su pedido', !!(await buy.rpc('accept_order', { p_order_id: orderId })).error);

await rpc(sup, 'accept_order', { p_order_id: orderId });
const open = await rpc(car, 'list_open_deliveries', {}) as { delivery_id: string; dropoff_zone: string }[];
const delivery = open.find((d) => d.dropoff_zone === 'León Centro');
check('bolsa de entregas muestra zona aproximada', !!delivery);
const offerId = await rpc(car, 'submit_offer', { p_delivery_id: delivery!.delivery_id, p_fee_cents: 5000 }) as string;
await rpc(buy, 'accept_offer', { p_offer_id: offerId });
check('doble aceptación de oferta rechazada', !!(await buy.rpc('accept_offer', { p_offer_id: offerId })).error);
check('pedido en awaiting_payment', (await status(buy, orderId)) === 'awaiting_payment');
check('transportista asignado ve la dirección', (await car.rpc('get_order_address', { p_order_id: orderId })).data === 'Calle Madero 123, Centro, León');

await fnCall(buy, { action: 'create-charges', order_id: orderId });
const { data: reqs } = await buy.from('payment_requests').select('id,kind,amount_cents,status,qr_string').eq('order_id', orderId).order('kind');
check('dos cobros independientes creados', reqs?.length === 2 && reqs.every((r) => r.status === 'awaiting_payment'), JSON.stringify(reqs?.map((r) => [r.kind, r.amount_cents, r.status])));
const goods = reqs!.find((r) => r.kind === 'goods')!, freight = reqs!.find((r) => r.kind === 'freight')!;
check('QR mock etiquetado como simulado', String(goods.qr_string).startsWith('SIMULADO'));

check('recogida bloqueada antes de pagos', !!(await car.rpc('mark_picked_up', { p_delivery_id: delivery!.delivery_id })).error);
await fnCall(buy, { action: 'mock-pay', payment_request_id: goods.id });
check('pago parcial: pedido sigue esperando pagos', (await status(sup, orderId)) === 'awaiting_payment');
await fnCall(buy, { action: 'mock-pay', payment_request_id: freight.id });
check('ambos pagos: listo para recoger', (await status(car, orderId)) === 'ready_for_pickup');

await rpc(car, 'mark_picked_up', { p_delivery_id: delivery!.delivery_id });
await rpc(car, 'request_delivery_confirmation', { p_delivery_id: delivery!.delivery_id });
await rpc(buy, 'confirm_delivery', { p_order_id: orderId });
check('pedido completado', (await status(buy, orderId)) === 'completed');
const supId = (await sup.auth.getUser()).data.user!.id;
await rpc(buy, 'create_review', { p_order_id: orderId, p_target_id: supId, p_rating: 5, p_comment: 'Excelente' });
check('reseña duplicada rechazada', !!(await buy.rpc('create_review', { p_order_id: orderId, p_target_id: supId, p_rating: 4, p_comment: 'x' })).error);
check('cliente no puede llamar record_payment_transaction', !!(await buy.rpc('record_payment_transaction', { p_provider: 'mock', p_environment: 'mock', p_external_request_id: 'x', p_external_transaction_id: 'y', p_bank_account_external_id: null, p_received_cents: 1, p_received_at: new Date().toISOString() })).error);
check('cliente no lee payment_transactions', ((await buy.from('payment_transactions').select('id')).data ?? []).length === 0);

console.log(results.join('\n'));
console.log(failed ? 'RESULTADO: FAIL' : 'RESULTADO: PASS');
process.exit(failed ? 1 : 0);
