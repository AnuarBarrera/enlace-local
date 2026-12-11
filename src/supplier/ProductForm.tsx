import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/api';
import { CATEGORY_LABELS, pesosToCents } from '../lib/format';
import { useAuth } from '../auth/useAuth';

export default function ProductForm({ onCreated }: { onCreated: () => void }) {
  const { session } = useAuth();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('empaques');
  const [unit, setUnit] = useState('pieza');
  const [minQty, setMinQty] = useState('1');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    const cents = pesosToCents(price);
    const min = Number(minQty);
    const st = Number(stock);
    if (!title.trim() || !unit.trim()) return setError('Título y unidad son obligatorios.');
    if (!Number.isInteger(min) || min <= 0) return setError('El mínimo debe ser un entero mayor a 0.');
    if (cents === null || cents <= 0) return setError('El precio debe ser mayor a 0 (en pesos).');
    if (!Number.isInteger(st) || st < 0) return setError('El stock debe ser un entero mayor o igual a 0.');
    setBusy(true);
    try {
      const { error: err } = await supabase.from('products').insert({
        supplier_id: session?.user.id,
        title: title.trim(),
        category,
        unit: unit.trim(),
        min_qty: min,
        price_cents: cents,
        stock_qty: st,
      });
      if (err) throw err;
      setTitle('');
      setPrice('');
      setStock('0');
      setOk('Producto publicado.');
      onCreated();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="stack">
      <h3>Agregar producto</h3>
      <label>
        Título
        <input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Categoría
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        Unidad
        <input required maxLength={30} value={unit} onChange={(e) => setUnit(e.target.value)} />
      </label>
      <label>
        Mínimo de compra
        <input inputMode="numeric" value={minQty} onChange={(e) => setMinQty(e.target.value)} />
      </label>
      <label>
        Precio por unidad (MXN)
        <input inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} />
      </label>
      <label>
        Stock
        <input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value)} />
      </label>
      {error && <div className="alert error">{error}</div>}
      {ok && <div className="alert ok">{ok}</div>}
      <button type="submit" disabled={busy}>
        {busy ? 'Guardando…' : 'Publicar producto'}
      </button>
    </form>
  );
}
