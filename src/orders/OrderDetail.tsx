import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg, invokeOrThrow, rpcOrThrow } from '../lib/api';
import {
  centsToMXN,
  DELIVERY_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_TIMELINE,
} from '../lib/format';
import { useAuth } from '../auth/useAuth';
import type { Delivery, DeliveryOffer, Order, OrderItem, PaymentRequest, Review } from '../lib/types';
import PaymentsPanel from './PaymentsPanel';
import ReviewForm from './ReviewForm';
import { useOrderRealtime } from './useOrderRealtime';

interface Bundle {
  order: Order;
  items: OrderItem[];
  delivery: Delivery | null;
  offers: DeliveryOffer[];
  payments: PaymentRequest[];
  reviews: Review[];
  names: Record<string, string>;
  address: string | null;
}

export default function OrderDetail() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const [data, setData] = useState<Bundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const orderRes = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
    if (orderRes.error) {
      setLoadError(errMsg(orderRes.error));
      return;
    }
    if (!orderRes.data) {
      setLoadError('Pedido no encontrado o sin acceso.');
      return;
    }
    const order = orderRes.data as Order;
    const [itemsRes, deliveryRes, paymentsRes, reviewsRes] = await Promise.all([
      supabase.from('order_items').select('*').eq('order_id', id),
      supabase.from('deliveries').select('*').eq('order_id', id).maybeSingle(),
      supabase.from('payment_requests').select('*').eq('order_id', id).order('created_at'),
      supabase.from('reviews').select('*').eq('order_id', id),
    ]);
    const delivery = (deliveryRes.data as Delivery | null) ?? null;

    let offers: DeliveryOffer[] = [];
    if (delivery) {
      const offersRes = await supabase
        .from('delivery_offers')
        .select('*')
        .eq('delivery_id', delivery.id)
        .order('fee_cents');
      offers = (offersRes.data ?? []) as DeliveryOffer[];
    }

    // Dirección exacta: solo si la RPC responde (comprador o transportista asignado).
    let address: string | null = null;
    const addrRes = await supabase.rpc('get_order_address', { p_order_id: id });
    if (!addrRes.error && typeof addrRes.data === 'string') address = addrRes.data;

    const ids = [order.buyer_id, order.supplier_id, delivery?.carrier_id].filter((x): x is string => !!x);
    const profRes = await supabase.from('profiles').select('id, business_name').in('id', ids);
    const names: Record<string, string> = {};
    for (const p of (profRes.data ?? []) as { id: string; business_name: string }[]) names[p.id] = p.business_name;

    setLoadError(null);
    setData({
      order,
      items: (itemsRes.data ?? []) as OrderItem[],
      delivery,
      offers,
      payments: (paymentsRes.data ?? []) as PaymentRequest[],
      reviews: (reviewsRes.data ?? []) as Review[],
      names,
      address,
    });
  }, [id]);

  useEffect(() => {
    // Carga inicial asincrona; el setState ocurre tras await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useOrderRealtime(id, load);

  async function act(fn: () => Promise<unknown>, msg?: string) {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await fn();
      if (msg) setNotice(msg);
      await load();
    } catch (err) {
      setActionError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <div className="alert error">{loadError}</div>;
  if (!data) return <p className="muted">Cargando…</p>;

  const { order, items, delivery, offers, payments, reviews, names, address } = data;
  const isBuyer = order.buyer_id === uid;
  const isSupplier = order.supplier_id === uid;
  const isCarrier = !!delivery && delivery.carrier_id === uid;
  const isParticipant = isBuyer || isSupplier || isCarrier;
  const status = order.status;
  const timelineIdx = ORDER_TIMELINE.indexOf(status);

  const createCharges = () => invokeOrThrow('payments', { action: 'create-charges', order_id: id });
  const reconcile = () => invokeOrThrow('payments', { action: 'reconcile', order_id: id });

  // Contrapartes a reseñar (solo al completar y si aún no reseñé a esa persona).
  const reviewTargets: { id: string; label: string }[] = [];
  if (status === 'completed' && isParticipant) {
    if (isBuyer) {
      reviewTargets.push({ id: order.supplier_id, label: names[order.supplier_id] ?? 'proveedor' });
      if (delivery?.carrier_id) reviewTargets.push({ id: delivery.carrier_id, label: names[delivery.carrier_id] ?? 'transportista' });
    } else {
      reviewTargets.push({ id: order.buyer_id, label: names[order.buyer_id] ?? 'comprador' });
    }
  }
  const pendingReviews = reviewTargets.filter((t) => !reviews.some((r) => r.author_id === uid && r.target_id === t.id));

  const canCancel = (isBuyer || isSupplier) && status !== 'completed' && status !== 'cancelled';

  return (
    <section className="detail">
      <Link to="/pedidos" className="small">
        ← Mis pedidos
      </Link>
      <h1>Pedido {id.slice(0, 8)}</h1>

      {actionError && <div className="alert error">{actionError}</div>}
      {notice && <div className="alert ok">{notice}</div>}

      <div className="card">
        <div className="row-between">
          <strong>Estado</strong>
          <span className="badge">{ORDER_STATUS_LABELS[status]}</span>
        </div>
        {status === 'cancelled' || status === 'manual_review' ? null : (
          <ol className="timeline">
            {ORDER_TIMELINE.map((s, i) => (
              <li key={s} className={i <= timelineIdx ? 'done' : ''}>
                {ORDER_STATUS_LABELS[s]}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="card">
        <h2>Mercancía</h2>
        <ul className="list small">
          {items.map((it) => (
            <li key={it.id}>
              {it.qty} {it.unit_snapshot} × {it.title_snapshot} · {centsToMXN(it.unit_price_cents * it.qty)}
            </li>
          ))}
        </ul>
        <p>
          <strong>Total mercancía:</strong> {centsToMXN(order.goods_total_cents)} MXN
        </p>
        <p className="small">
          Proveedor: {names[order.supplier_id] ?? '—'} · Comprador: {names[order.buyer_id] ?? '—'}
        </p>
        <p className="small">
          Recolección: {delivery?.pickup_zone ?? 'por definir'} · Entrega: {order.dropoff_zone}
        </p>
        {delivery && (
          <p className="small">
            Flete: {delivery.fee_cents != null ? `${centsToMXN(delivery.fee_cents)} MXN` : 'por asignar'} · Estado de entrega:{' '}
            {DELIVERY_STATUS_LABELS[delivery.status]}
            {delivery.carrier_id && ` · Transportista: ${names[delivery.carrier_id] ?? '—'}`}
          </p>
        )}
        {address && (
          <p className="small">
            <strong>Dirección exacta:</strong> {address}
          </p>
        )}
      </div>

      {isBuyer && status === 'accepted' && delivery && delivery.status === 'open' && (
        <div className="card stack">
          <h2>Ofertas de transportistas</h2>
          {offers.length === 0 && <p className="muted small">Aún no hay ofertas.</p>}
          {offers.map((o) => (
            <div key={o.id} className="row-between">
              <span>
                {names[o.carrier_id] ?? 'Transportista'} · {centsToMXN(o.fee_cents)}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await rpcOrThrow('accept_offer', { p_offer_id: o.id });
                    await createCharges();
                  }, 'Oferta aceptada. Generando cobros…')
                }
              >
                Elegir
              </button>
            </div>
          ))}
        </div>
      )}

      <PaymentsPanel
        payments={payments}
        isBuyer={isBuyer}
        isParticipant={isParticipant}
        busy={busy}
        onCreateCharges={() => act(async () => { await createCharges(); }, 'Cobros generados.')}
        onMockPay={(prId) =>
          act(async () => {
            await invokeOrThrow('payments', { action: 'mock-pay', payment_request_id: prId });
          }, 'Pago simulado.')
        }
        onReconcile={() => act(async () => { await reconcile(); }, 'Pagos verificados.')}
      />

      {(isCarrier && status === 'ready_for_pickup' && delivery) || (isCarrier && status === 'in_transit' && delivery) ||
      (isBuyer && status === 'delivery_pending_confirmation') || canCancel ? (
        <div className="card row-actions">
          {isCarrier && status === 'ready_for_pickup' && delivery && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(() => rpcOrThrow('mark_picked_up', { p_delivery_id: delivery.id }), 'Recogida marcada.')}
            >
              Marcar recogida
            </button>
          )}
          {isCarrier && status === 'in_transit' && delivery && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(() => rpcOrThrow('request_delivery_confirmation', { p_delivery_id: delivery.id }), 'Confirmación solicitada.')
              }
            >
              Solicitar confirmación de entrega
            </button>
          )}
          {isBuyer && status === 'delivery_pending_confirmation' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => act(() => rpcOrThrow('confirm_delivery', { p_order_id: id }), 'Entrega confirmada.')}
            >
              Confirmar entrega recibida
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm('¿Cancelar este pedido?')) {
                  void act(() => rpcOrThrow('cancel_order', { p_order_id: id }), 'Pedido cancelado.');
                }
              }}
            >
              Cancelar pedido
            </button>
          )}
        </div>
      ) : null}

      {pendingReviews.length > 0 && (
        <div className="stack">
          <h2>Reseñas</h2>
          {pendingReviews.map((t) => (
            <ReviewForm key={t.id} orderId={id} targetId={t.id} label={t.label} onDone={() => void load()} />
          ))}
        </div>
      )}
    </section>
  );
}
