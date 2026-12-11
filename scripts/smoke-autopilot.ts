// Prueba del autopilot demo: el humano juega un papel y los bots hacen el resto (pagos mock).
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const env: Record<string, string> = {};
for (const f of ['.env', '.env.local']) for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (m && m[2]) env[m[1]] = m[2]; }
async function login(email: string) { const c = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email, password: env.DEMO_PASSWORD }); if (error) throw error; return c; }
let fail = false;
async function drive(c: Awaited<ReturnType<typeof login>>, orderId: string, mine: (s: string, deliveryId: string) => Promise<boolean>) {
  for (let i = 0; i < 30; i++) {
    const { data: o } = await c.from('orders').select('status').eq('id', orderId).single();
    if (o?.status === 'completed') return 'completed';
    const { data: d } = await c.from('deliveries').select('id').eq('order_id', orderId).maybeSingle();
    const { data: msg, error } = await c.rpc('demo_autopilot_step', { p_order_id: orderId });
    if (error) throw new Error('autopilot: ' + error.message);
    if (msg === 'need_charges') { const r = await c.functions.invoke('payments', { body: { action: 'create-charges', order_id: orderId } }); if (r.error) throw new Error('charges ' + r.error.message); console.log('  · cobros creados'); continue; }
    if (msg) { console.log('  🤖', msg); continue; }
    if (!(await mine(o!.status, d?.id))) return 'stuck at ' + o!.status;
  }
  return 'too many steps';
}
// 1) Humano = transportista
const car = await login('transportista@demo.local');
const { data: o1, error: e1 } = await car.rpc('demo_start'); if (e1) throw e1;
console.log('Transportista, pedido', o1);
// El transportista oferta desde la bolsa y el bot comprador lo asigna.
const { data: open } = await car.rpc('list_open_deliveries');
const mineD = (open as { delivery_id: string }[]).find(Boolean)!;
{ const { error } = await car.rpc('submit_offer', { p_delivery_id: mineD.delivery_id, p_fee_cents: 5000 }); console.log('  👤 Juan ofertó desde la bolsa', error?.message ?? ''); }
for (let i = 0; i < 3; i++) { const { data: m } = await car.rpc('demo_autopilot_delivery', { p_delivery_id: mineD.delivery_id }); if (m) console.log('  🤖', m); }
const r1 = await drive(car, o1 as string, async (s, did) => {
  if (s === 'accepted') { const { error } = await car.rpc('submit_offer', { p_delivery_id: did, p_fee_cents: 5000 }); console.log('  👤 Juan ofertó', error?.message ?? ''); return !error; }
  if (s === 'ready_for_pickup') { const { error } = await car.rpc('mark_picked_up', { p_delivery_id: did }); console.log('  👤 Juan recogió', error?.message ?? ''); return !error; }
  if (s === 'in_transit') { const { error } = await car.rpc('request_delivery_confirmation', { p_delivery_id: did }); console.log('  👤 Juan pidió confirmación', error?.message ?? ''); return !error; }
  return false;
});
console.log(r1 === 'completed' ? 'PASS transportista' : 'FAIL transportista: ' + r1); if (r1 !== 'completed') fail = true;
// 2) Humano = comprador
const buy = await login('comprador@demo.local');
const { data: p } = await buy.from('products').select('id').eq('title', 'Caja de cartón 40x30x30').single();
const { data: o2, error: e2 } = await buy.rpc('create_order', { p_product_id: p!.id, p_qty: 10, p_dropoff_zone: 'León Centro', p_address: 'Calle Madero 123' }); if (e2) throw e2;
console.log('Comprador, pedido', o2);
const r2 = await drive(buy, o2 as string, async (s) => {
  if (s === 'accepted') { const { data: offs } = await buy.from('delivery_offers').select('id').eq('status', 'pending'); if (!offs?.length) return false; const { error } = await buy.rpc('accept_offer', { p_offer_id: offs[0].id }); console.log('  👤 Marco eligió oferta', error?.message ?? ''); return !error; }
  if (s === 'awaiting_payment') {
    const { data: reqs } = await buy.from('payment_requests').select('id,status').eq('order_id', o2);
    if (reqs!.some((r) => r.status === 'pending_creation')) { await buy.functions.invoke('payments', { body: { action: 'create-charges', order_id: o2, method: 'qr' } }); console.log('  👤 Marco generó QR'); return true; }
    const next = reqs!.find((r) => r.status === 'awaiting_payment'); if (!next) return false;
    const r = await buy.functions.invoke('payments', { body: { action: 'mock-pay', payment_request_id: next.id } }); console.log('  👤 Marco pagó (simulado)', r.error?.message ?? ''); return !r.error;
  }
  if (s === 'delivery_pending_confirmation') { const { error } = await buy.rpc('confirm_delivery', { p_order_id: o2 }); console.log('  👤 Marco confirmó'); return !error; }
  return false;
});
console.log(r2 === 'completed' ? 'PASS comprador' : 'FAIL comprador: ' + r2); if (r2 !== 'completed') fail = true;
process.exit(fail ? 1 : 0);
