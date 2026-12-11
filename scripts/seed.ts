// Seed de demo: 3 usuarios aislados, catálogo y cuentas de cobro.
// Uso: npm run seed            (cuentas mock)
//      npm run seed -- --live  (además vincula la cuenta Pey ACTIVE: solo GET /bank-account/{id})
// Lee secretos de .env.local; nunca los imprime.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const file of ['.env', '.env.local']) {
    let text = '';
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && m[2] !== '') env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v)) as Record<string, string> };
}

const env = loadEnv();
const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
const secret = env.SUPABASE_SECRET_KEY;
const password = env.DEMO_PASSWORD;
if (!url || !secret || !password) throw new Error('Faltan SUPABASE_URL/VITE_SUPABASE_URL, SUPABASE_SECRET_KEY o DEMO_PASSWORD');
const live = process.argv.includes('--live');

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function must(p: PromiseLike<{ data: any; error: { message: string } | null }>, what: string): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

async function ensureUser(email: string): Promise<string> {
  const list = await must(db.auth.admin.listUsers({ perPage: 1000 }), 'listUsers');
  const found = list.users.find((u: { email?: string; id: string }) => u.email === email);
  if (found) return found.id;
  const created = await must(db.auth.admin.createUser({ email, password, email_confirm: true }), `createUser ${email}`);
  return created.user!.id;
}

const users = {
  supplier: { email: 'proveedor@demo.local', display: 'Laura (proveedor)', business: 'Cajas del Bajío', locality: 'León', roles: ['supplier'] },
  buyer: { email: 'comprador@demo.local', display: 'Marco (comprador)', business: 'Abarrotes La Esquina', locality: 'León', roles: ['buyer'] },
  carrier: { email: 'transportista@demo.local', display: 'Juan (transportista)', business: 'Fletes Rápidos Juan', locality: 'León', roles: ['carrier'] },
} as const;

const ids: Record<string, string> = {};
for (const [key, u] of Object.entries(users)) {
  const id = await ensureUser(u.email);
  ids[key] = id;
  await must(db.from('profiles').upsert({ id, display_name: u.display, business_name: u.business, locality: u.locality }), 'profiles');
  await must(db.from('profile_contacts').upsert({ profile_id: id, phone: '4770000000' }), 'contacts');
  for (const role of u.roles) await must(db.from('profile_roles').upsert({ profile_id: id, role }), 'roles');
}
await must(db.from('carrier_profiles').upsert({ profile_id: ids.carrier, zone: 'León centro y norte', capacity_description: 'Camioneta 1.5 t', available: true }), 'carrier');

const products = [
  { title: 'Caja de cartón 40x30x30', category: 'empaques', description: 'Corrugado sencillo, café.', unit: 'pieza', min_qty: 10, price_cents: 2000, stock_qty: 100 },
  { title: 'Caja muestra (demo en vivo, 1 centavo)', category: 'empaques', description: 'Producto para probar un cobro CoDi real de $0.01.', unit: 'pieza', min_qty: 1, price_cents: 1, stock_qty: 50 },
];
for (const p of products) {
  const existing = await must(db.from('products').select('id').eq('supplier_id', ids.supplier).eq('title', p.title), 'products select');
  if (existing.length === 0) await must(db.from('products').insert({ ...p, supplier_id: ids.supplier }), 'products insert');
}

for (const key of ['supplier', 'carrier']) {
  await must(db.from('payment_accounts').upsert({
    owner_id: ids[key], external_account_id: `mock-acct-${key}`, provider: 'mock', environment: 'mock',
    status: 'active', masked_clabe: '****1234', consent_reference: 'demo-mock', verified_at: new Date().toISOString(),
  }, { onConflict: 'owner_id,provider,environment' }), 'mock account');
}

if (live) {
  // Cuenta registrada (ULID ACTIVE) si existe; si no, excepción documentada: cuenta CoDi propia del
  // operador ligada a la API key (centinela explícito, ver docs/desiciones.md). Solo lectura en Pey.
  const OPERATOR = 'pey-api-key-operator-account';
  const key = env.PEY_API_KEY, acct = env.PEY_BANK_ACCOUNT_ID ?? '';
  if (!key) throw new Error('Falta PEY_API_KEY');
  let externalId = OPERATOR, masked = 'Cuenta CoDi del operador';
  if (/^[0-9A-HJKMNP-TV-Z]{26}$/.test(acct)) {
    const res = await fetch(`https://api.pey.mx/bank-account/${encodeURIComponent(acct)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`GET /bank-account falló: HTTP ${res.status}`);
    const body = await res.json() as { id: string; codiStatus: string; clabe?: string };
    if (body.codiStatus !== 'ACTIVE') throw new Error(`La cuenta Pey no está ACTIVE (estado ${body.codiStatus})`);
    externalId = body.id; masked = `****${(body.clabe ?? '').slice(-4).padStart(4, '0')}`;
  }
  for (const k of ['supplier', 'carrier']) {
    await must(db.from('payment_accounts').upsert({
      owner_id: ids[k], external_account_id: externalId, provider: 'pey', environment: 'live', status: 'active',
      masked_clabe: masked, consent_reference: 'demo-cuenta-propia-del-operador', verified_at: new Date().toISOString(),
    }, { onConflict: 'owner_id,provider,environment' }), 'live account');
  }
  console.log(`Cuenta live vinculada a proveedor y transportista de demo: ${masked}.`);
}
console.log('Seed listo: proveedor@demo.local, comprador@demo.local, transportista@demo.local');
