import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg, rpcOrThrow } from '../lib/api';
import { centsToMXN, ORDER_STATUS_LABELS } from '../lib/format';
import { useAuth } from '../auth/useAuth';
import { useRealtimeReload } from '../lib/useRealtimeReload';
import type { Order, Product } from '../lib/types';
import ProductForm from './ProductForm';
import ImportReview from './ImportReview';
import { EmptyState, NextStep } from '../ui/ui';
import DemoStartCard from '../ui/DemoStartCard';

export default function SupplierPanel() {
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, o] = await Promise.all([
      supabase.from('products').select('*').eq('supplier_id', uid).order('created_at', { ascending: false }),
      supabase.from('orders').select('*').eq('supplier_id', uid).order('created_at', { ascending: false }),
    ]);
    if (p.error) setError(errMsg(p.error));
    if (o.error) setError(errMsg(o.error));
    setProducts((p.data ?? []) as Product[]);
    setOrders((o.data ?? []) as Order[]);
  }, [uid]);

  useEffect(() => {
    // Carga inicial asincrona; el setState ocurre tras await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useRealtimeReload(`supplier-${uid}`, [{ table: 'orders' }], load);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Proveedor</h1>
      {error && <div className="alert error">{error}</div>}
      <DemoStartCard />

      <NextStep
        title={orders.some((o) => o.status === 'requested') ? 'Acepta el pedido nuevo' : 'Mantén tu catálogo al día'}
        hint={
          orders.some((o) => o.status === 'requested')
            ? 'El comprador espera tu confirmación. Su pedido se actualiza en vivo.'
            : 'Agrega productos o importa tu catálogo desde una foto.'
        }
      />
      <h2>Pedidos recibidos</h2>
      {orders.length === 0 && <EmptyState icon="📋">Aún no tienes pedidos.</EmptyState>}
      <ul className="list">
        {orders.map((o) => (
          <li key={o.id} className="card">
            <div className="row-between">
              <Link to={`/pedidos/${o.id}`}>Pedido {o.id.slice(0, 8)}</Link>
              <span className="badge">{ORDER_STATUS_LABELS[o.status]}</span>
            </div>
            <div className="small muted">
              {centsToMXN(o.goods_total_cents)} MXN · entrega en {o.dropoff_zone}
            </div>
            {o.status === 'requested' && (
              <div className="row-actions">
                <button type="button" disabled={busy} onClick={() => act(() => rpcOrThrow('accept_order', { p_order_id: o.id }))}>
                  Aceptar
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => act(() => rpcOrThrow('cancel_order', { p_order_id: o.id }))}
                >
                  Rechazar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <h2>Mis productos</h2>
      {products.length === 0 && <p className="muted">Aún no tienes productos.</p>}
      <ul className="list">
        {products.map((p) => (
          <li key={p.id} className="card">
            <strong>{p.title}</strong>
            <div className="small muted">
              {centsToMXN(p.price_cents)} MXN por {p.unit} · mínimo {p.min_qty} · stock {p.stock_qty}
              {!p.active && ' · inactivo'}
            </div>
          </li>
        ))}
      </ul>

      <div className="card">
        <ProductForm onCreated={load} />
      </div>
      <div className="card">
        <ImportReview onPublished={load} />
      </div>
      {busy && <p className="muted small">Guardando…</p>}
    </section>
  );
}
