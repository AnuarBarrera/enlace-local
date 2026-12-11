import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg, rpcOrThrow } from '../lib/api';
import { centsToMXN, DELIVERY_STATUS_LABELS, pesosToCents } from '../lib/format';
import { useAuth } from '../auth/useAuth';
import { useRealtimeReload } from '../lib/useRealtimeReload';
import type { Delivery, OpenDelivery } from '../lib/types';

export default function CarrierBoard() {
  const { session } = useAuth();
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

      <h2>Entregas abiertas</h2>
      {loaded && open.length === 0 && <p className="muted">No hay entregas abiertas por ahora.</p>}
      <ul className="list">
        {open.map((d) => (
          <li key={d.delivery_id} className="card">
            <div>
              <strong>
                {d.pickup_zone} → {d.dropoff_zone}
              </strong>
            </div>
            <div className="small muted">{d.goods_summary}</div>
            {d.my_offer_cents != null && <div className="small">Tu oferta: {centsToMXN(d.my_offer_cents)}</div>}
            <div className="row-actions">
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
      {loaded && assigned.length === 0 && <p className="muted">Aún no tienes entregas asignadas.</p>}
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
