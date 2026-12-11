import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { errMsg } from '../lib/api';
import { CATEGORY_LABELS, centsToMXN, pesosToCents } from '../lib/format';
import type { ProductWithSupplier } from '../lib/types';
import { EmptyState, NextStep, Skeleton } from '../ui/ui';

const CATEGORY_ICONS: Record<string, string> = { empaques: '📦', textiles: '🧵', no_perecedero: '🥫' };

type Sort = 'precio' | 'reputacion';

const SORT_LABELS: Record<Sort, string> = {
  precio: 'Precio (menor a mayor)',
  reputacion: 'Reputación (mayor a menor)',
};

export default function CatalogPage() {
  const [products, setProducts] = useState<ProductWithSupplier[] | null>(null);
  const [avgBySupplier, setAvgBySupplier] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [locality, setLocality] = useState('');
  const [sort, setSort] = useState<Sort>('precio');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      let q = supabase
        .from('products')
        .select('*, supplier:profiles!products_supplier_id_fkey(business_name, locality)')
        .eq('active', true);
      const s = search.trim();
      if (s) q = q.ilike('title', `%${s}%`);
      const { data, error: err } = await q;
      if (cancelled) return;
      if (err) {
        setError(errMsg(err));
        return;
      }
      setError(null);
      setProducts(data as ProductWithSupplier[]);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [search]);

  useEffect(() => {
    async function loadReviews() {
      const { data } = await supabase.from('reviews').select('target_id, rating');
      const acc: Record<string, { sum: number; n: number }> = {};
      for (const r of (data ?? []) as { target_id: string; rating: number }[]) {
        const cur = acc[r.target_id] ?? { sum: 0, n: 0 };
        acc[r.target_id] = { sum: cur.sum + r.rating, n: cur.n + 1 };
      }
      const avg: Record<string, number> = {};
      for (const [id, v] of Object.entries(acc)) avg[id] = v.sum / v.n;
      setAvgBySupplier(avg);
    }
    void loadReviews();
  }, []);

  const localities = useMemo(
    () => Array.from(new Set((products ?? []).flatMap((p) => (p.supplier ? [p.supplier.locality] : [])))).sort(),
    [products],
  );

  const shown = useMemo(() => {
    const max = pesosToCents(maxPrice);
    const list = (products ?? []).filter(
      (p) =>
        (!category || p.category === category) &&
        (!locality || p.supplier?.locality === locality) &&
        (max === null || p.price_cents <= max),
    );
    if (sort === 'precio') {
      list.sort((a, b) => a.price_cents - b.price_cents);
    } else {
      const rep = (p: ProductWithSupplier) => avgBySupplier[p.supplier_id] ?? -1;
      list.sort((a, b) => rep(b) - rep(a));
    }
    return list;
  }, [products, category, locality, maxPrice, sort, avgBySupplier]);

  return (
    <section>
      <h1>Catálogo</h1>
      <NextStep title="Elige un producto" hint="Compra directo a un proveedor de tu red local. Tú eliges cantidad y entrega." />
      <div className="filters">
        <input type="search" placeholder="Buscar producto" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Todas las categorías</option>
          {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <input
          inputMode="decimal"
          placeholder="Precio máximo (MXN)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
        />
        <select value={locality} onChange={(e) => setLocality(e.target.value)}>
          <option value="">Todas las localidades</option>
          {localities.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Ordenar">
          <option value="precio">{SORT_LABELS.precio}</option>
          <option value="reputacion">{SORT_LABELS.reputacion}</option>
        </select>
      </div>
      <p className="muted small">Ordenado por: {SORT_LABELS[sort]}</p>

      {error && <div className="alert error">{error}</div>}
      {products === null && !error && <Skeleton lines={4} />}
      {products !== null && shown.length === 0 && (
        <EmptyState icon="🔎">No hay productos con estos filtros. Prueba con otra categoría o precio.</EmptyState>
      )}

      <ul className="grid">
        {shown.map((p) => {
          const avg = avgBySupplier[p.supplier_id];
          return (
            <li key={p.id} className="card product">
              <Link to={`/producto/${p.id}`} className="product-title">
                {p.title}
              </Link>
              <div className="muted small">
                <span aria-hidden="true">{CATEGORY_ICONS[p.category] ?? '📦'}</span> {CATEGORY_LABELS[p.category]}
              </div>
              <div className="price">
                {centsToMXN(p.price_cents)} <span className="unit">MXN por {p.unit}</span>
              </div>
              <div className="small">mínimo {p.min_qty}</div>
              <div className="small muted">
                {p.supplier?.business_name ?? 'Proveedor'} · {p.supplier?.locality ?? ''}
              </div>
              <div className="small">{avg === undefined ? 'Sin calificación' : `★ ${avg.toFixed(1)} de reputación`}</div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
