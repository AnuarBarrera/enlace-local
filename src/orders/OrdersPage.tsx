import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/api';
import { centsToMXN, ORDER_STATUS_LABELS } from '../lib/format';
import { useRealtimeReload } from '../lib/useRealtimeReload';
import type { Order } from '../lib/types';
import { EmptyState, NextStep, Skeleton } from '../ui/ui';

function nextOrderTitle(orders: Order[]): string {
  const open = orders.find((o) => o.status !== 'completed' && o.status !== 'cancelled');
  if (!open) return 'Todo al día';
  switch (open.status) {
    case 'requested':
      return 'Espera la aceptación del proveedor';
    case 'awaiting_payment':
      return 'Paga los cobros de tu pedido';
    case 'delivery_pending_confirmation':
      return 'Confirma la entrega recibida';
    default:
      return 'Sigue el avance de tu pedido';
  }
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // RLS limita las filas a pedidos donde soy comprador, proveedor o transportista asignado.
  const load = useCallback(async () => {
    const { data, error: err } = await supabase.from('orders').select('*').order('created_at', { ascending: false });
    if (err) {
      setError(errMsg(err));
      return;
    }
    setError(null);
    setOrders((data ?? []) as Order[]);
  }, []);

  useEffect(() => {
    // Carga inicial asincrona; el setState ocurre tras await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useRealtimeReload('orders-list', [{ table: 'orders' }, { table: 'deliveries' }], load);

  return (
    <section>
      <h1>Mis pedidos</h1>
      {error && <div className="alert error">{error}</div>}
      {orders === null && !error && <Skeleton lines={3} />}
      {orders !== null && orders.length === 0 && (
        <>
          <NextStep title="Elige un producto del catálogo" hint="Define cantidad y zona de entrega para abrir tu primer pedido." />
          <EmptyState icon="🛒">Aún no tienes pedidos. Tu primera compra aparecerá aquí.</EmptyState>
        </>
      )}
      {orders !== null && orders.length > 0 && (
        <NextStep
          title={nextOrderTitle(orders)}
          hint="Abre un pedido para ver su avance en vivo."
        />
      )}
      <ul className="list">
        {(orders ?? []).map((o) => (
          <li key={o.id} className="card">
            <div className="row-between">
              <Link to={`/pedidos/${o.id}`}>Pedido {o.id.slice(0, 8)}</Link>
              <span className="badge">{ORDER_STATUS_LABELS[o.status]}</span>
            </div>
            <div className="small muted">
              {centsToMXN(o.goods_total_cents)} MXN · entrega en {o.dropoff_zone}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
