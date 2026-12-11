import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { errMsg, rpcOrThrow } from '../lib/api';

export default function DemoStartCard() {
  const navigate = useNavigate();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const orderId = await rpcOrThrow<string>('demo_start', {});
      // El transportista no ve el pedido hasta ser asignado: se queda en su bolsa para ofertar.
      if (location.pathname.startsWith('/transportista')) {
        window.dispatchEvent(new Event('demo:reload'));
      } else {
        navigate(`/pedidos/${orderId}`);
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <h2>Simular que llega un pedido</h2>
      <p className="small muted">Un comprador de prueba crea un pedido y los demás papeles avanzan solos.</p>
      {error && <div className="alert error">{error}</div>}
      <button type="button" disabled={busy} onClick={start}>
        Simular que llega un pedido
      </button>
    </div>
  );
}
