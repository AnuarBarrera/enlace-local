import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '../ui/toastContext';
import { supabase } from '../lib/supabase';
import { errMsg, rpcOrThrow } from '../lib/api';
import { centsToMXN, DELIVERY_STATUS_LABELS, pesosToCents } from '../lib/format';
import { useAuth } from '../auth/useAuth';
import { useRealtimeReload } from '../lib/useRealtimeReload';
import type { Delivery, OpenDelivery } from '../lib/types';
import { EmptyState, NextStep } from '../ui/ui';
import DemoStartCard from '../ui/DemoStartCard';

export default function CarrierBoard() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const uid = session?.user.id ?? '';
  const [open, setOpen] = useState<OpenDelivery[]>([]);
  const [assigned, setAssigned] = useState<Delivery[]>([]);
  const [fees, setFees] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const openRows = await rpcOrThrow<OpenDelivery[]>('list_open_deliveries', {});
      setOpen(openRows ?? []);
    } catch (err) {
      setError(errMsg(err));
    }
    const { data, error: err } = await supabase
      .from('deliveries')
      .select('*')
      .eq('carrier_id', uid)
      .order('created_at', { ascending: false });
    if (err) setError(errMsg(err));
    setAssigned((data ?? []) as Delivery[]);
    setLoaded(true);
  }, [uid]);

  useEffect(() => {
    // Carga inicial asincrona; el setState ocurre tras await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    const onReload = () => { void load(); };
    window.addEventListener('demo:reload', onReload);
    return () => window.removeEventListener('demo:reload', onReload);
  }, [load]);

  useRealtimeReload(`carrier-${uid}`, [{ table: 'deliveries' }, { table: 'delivery_offers' }], load);

  async function offer(deliveryId: string) {
    const cents = pesosToCents(fees[deliveryId] ?? '');
    if (cents === null || cents <= 0) {
      setError('Indica un flete mayor a 0 (en pesos).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpcOrThrow('submit_offer', { p_delivery_id: deliveryId, p_fee_cents: cents });
      setFees((prev) => ({ ...prev, [deliveryId]: '' }));
      await load();
      // Demo: el comprador bot elige tu oferta y te lleva al pedido asignado.
      for (let i = 0; i < 4; i++) {
        await new Promise((r) => setTimeout(r, 1800));
        const { data: msg } = await supabase.rpc('demo_autopilot_delivery', { p_delivery_id: deliveryId });
        if (typeof msg === 'string' && msg !== 'need_charges') toast.show(`🤖 ${msg}`);
        const { data: mine } = await supabase.from('deliveries').select('order_id').eq('id', deliveryId).maybeSingle();
        if (mine?.order_id) { navigate(`/pedidos/${mine.order_id}`); return; }
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Entregas</h1>
      {error && <div className="alert error">{error}</div>}
      <DemoStartCard />

      <NextStep
        title={open.length > 0 ? 'Ofrece tu tarifa en una entrega' : 'Espera nuevas entregas'}
        hint={
          open.length > 0
            ? 'Tu oferta llega en vivo al comprador. La dirección exacta se revela solo si te asignan.'
            : 'Las entregas nuevas aparecen aquí en vivo.'
        }
      />
      <h2>Entregas abiertas</h2>
      {loaded && open.length === 0 && <EmptyState icon="🚚">No hay entregas abiertas por ahora.</EmptyState>}
      <ul className="list">
        {open.map((d) => (
          <li key={d.delivery_id} className="card">
            <div className="route">
              <span>{d.pickup_zone}</span>
              <span className="route-arrow" aria-hidden="true">→</span>
              <span>{d.dropoff_zone}</span>
            </div>
            <p className="privacy-note">La dirección exacta se revela solo si te asignan.</p>
            <div className="small muted">{d.goods_summary}</div>
            {d.my_offer_cents != null && <div className="small">Tu oferta: {centsToMXN(d.my_offer_cents)}</div>}
            <div className="row-actions delivery-input">
              <input
                inputMode="decimal"
                placeholder="Flete (MXN)"
                aria-label="Flete en pesos"
                value={fees[d.delivery_id] ?? ''}
                onChange={(e) => setFees((prev) => ({ ...prev, [d.delivery_id]: e.target.value }))}
              />
              <button type="button" disabled={busy} onClick={() => offer(d.delivery_id)}>
                {d.my_offer_cents != null ? 'Actualizar oferta' : 'Ofertar'}
              </button>
            </div>
          </li>
        ))}
      </ul>

      <h2>Mis entregas asignadas</h2>
      {loaded && assigned.length === 0 && <EmptyState icon="📭">Aún no tienes entregas asignadas.</EmptyState>}
      <ul className="list">
        {assigned.map((d) => (
          <li key={d.id} className="card">
            <div className="row-between">
              <Link to={`/pedidos/${d.order_id}`}>Ver pedido {d.order_id.slice(0, 8)}</Link>
              <span className="badge">{DELIVERY_STATUS_LABELS[d.status]}</span>
            </div>
            <div className="small muted">
              {d.pickup_zone} → {d.dropoff_zone}
              {d.fee_cents != null && ` · flete ${centsToMXN(d.fee_cents)}`}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
