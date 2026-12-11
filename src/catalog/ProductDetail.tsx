import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg, rpcOrThrow } from '../lib/api';
import { CATEGORY_LABELS, centsToMXN } from '../lib/format';
import type { ProductWithSupplier } from '../lib/types';
import { locateAddress } from '../lib/geo';

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<ProductWithSupplier | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [zone, setZone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [geo, setGeo] = useState<'idle' | 'locating' | 'done' | 'error'>('idle');
  const [geoMsg, setGeoMsg] = useState<string | null>(null);

  async function fillFromLocation(overwrite: boolean) {
    setGeo('locating');
    setGeoMsg(null);
    try {
      const r = await locateAddress();
      setAddress((prev) => (overwrite || !prev.trim() ? r.address : prev));
      setZone((prev) => (overwrite || !prev.trim() ? r.zone : prev));
      setGeo('done');
      setGeoMsg('Dirección llenada con tu ubicación. Revísala y agrega número interior o referencias.');
    } catch (err) {
      setGeo('error');
      setGeoMsg(errMsg(err));
    }
  }

  useEffect(() => {
    // Autollenado al abrir el formulario: pide permiso de ubicación una vez.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fillFromLocation(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const { data, error: err } = await supabase
        .from('products')
        .select('*, supplier:profiles!products_supplier_id_fkey(business_name, locality)')
        .eq('id', id ?? '')
        .maybeSingle();
      if (cancelled) return;
      if (err) {
        setLoadError(errMsg(err));
        return;
      }
      if (!data) {
        setLoadError('Producto no encontrado.');
        return;
      }
      const p = data as ProductWithSupplier;
      setProduct(p);
      setQty(String(p.min_qty));
      setZone(p.supplier?.locality ?? '');
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!product) return;
    setError(null);
    const n = Number(qty);
    if (!Number.isInteger(n) || n < product.min_qty) {
      setError(`La cantidad debe ser un entero de al menos ${product.min_qty}.`);
      return;
    }
    if (!zone.trim() || !address.trim()) {
      setError('Indica la zona y la dirección de entrega.');
      return;
    }
    setBusy(true);
    try {
      const orderId = await rpcOrThrow<string>('create_order', {
        p_product_id: product.id,
        p_qty: n,
        p_dropoff_zone: zone.trim(),
        p_address: address.trim(),
      });
      navigate(`/pedidos/${orderId}`);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <div className="alert error">{loadError}</div>;
  if (!product) return <p className="muted">Cargando…</p>;

  const n = Number(qty);
  const total = Number.isInteger(n) && n > 0 ? product.price_cents * n : null;

  return (
    <section className="detail">
      <Link to="/catalogo" className="small">
        ← Volver al catálogo
      </Link>
      <div className="card">
        <h1>{product.title}</h1>
        <p className="muted small">
          {CATEGORY_LABELS[product.category]} · {product.supplier?.business_name ?? 'Proveedor'} ·{' '}
          {product.supplier?.locality ?? ''}
        </p>
        <p className="price">
          {centsToMXN(product.price_cents)} MXN por {product.unit}
        </p>
        <p className="small">Mínimo {product.min_qty} {product.unit}</p>
        {product.description && <p>{product.description}</p>}

        <form onSubmit={onSubmit} className="stack">
          <label>
            Cantidad ({product.unit})
            <input
              type="number"
              inputMode="numeric"
              min={product.min_qty}
              step={1}
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
          {total !== null && <p className="small">Total de mercancía: {centsToMXN(total)} MXN</p>}
          <label>
            Zona de entrega (aproximada)
            <input required maxLength={80} value={zone} onChange={(e) => setZone(e.target.value)} />
          </label>
          <div className="row-between">
            <span className="small muted">
              {geo === 'locating' ? '📍 Buscando tu ubicación…' : geoMsg}
            </span>
            <button type="button" className="btn-ghost geo-btn" disabled={geo === 'locating'} onClick={() => void fillFromLocation(true)}>
              📍 Usar mi ubicación
            </button>
          </div>
          <label>
            Dirección exacta
            <textarea required maxLength={300} rows={3} value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <p className="notice small">Dirección exacta: solo se comparte con el transportista asignado.</p>
          {error && <div className="alert error">{error}</div>}
          <button type="submit" disabled={busy}>
            {busy ? 'Creando pedido…' : 'Hacer pedido'}
          </button>
        </form>
      </div>
    </section>
  );
}
