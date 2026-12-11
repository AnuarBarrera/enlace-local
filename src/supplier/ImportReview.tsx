import { useState, type ChangeEvent } from 'react';
import { supabase } from '../lib/supabase';
import { errMsg, invokeOrThrow, rpcOrThrow } from '../lib/api';
import { CATEGORY_LABELS, pesosToCents } from '../lib/format';
import { useAuth } from '../auth/useAuth';
import type { CatalogImport, DraftItem, DraftJson } from '../lib/types';

const MAX_BYTES = 5 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

interface Row {
  title: string;
  category: string;
  unit: string;
  min_qty: string;
  price: string;
  stock: string;
  warnings: string[];
}

function toRow(it: DraftItem): Row {
  return {
    title: it.title ?? '',
    category: it.category ?? 'empaques',
    unit: it.unit ?? 'pieza',
    min_qty: it.min_qty == null ? '' : String(it.min_qty),
    price: it.price_cents == null ? '' : String(it.price_cents / 100),
    stock: it.stock_qty == null ? '0' : String(it.stock_qty),
    warnings: it.warnings ?? [],
  };
}

export default function ImportReview({ onPublished }: { onPublished: () => void }) {
  const { session } = useAuth();
  const uid = session?.user.id ?? '';
  const [importId, setImportId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftJson | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function runExtraction(id: string) {
    await invokeOrThrow('import-catalog', { import_id: id });
    const { data, error: err } = await supabase.from('catalog_imports').select('*').eq('id', id).single();
    if (err) throw err;
    const imp = data as CatalogImport;
    if (imp.status !== 'draft_ready' || !imp.draft_json) {
      throw new Error(imp.error ?? 'No se pudo generar el borrador.');
    }
    setDraft(imp.draft_json);
    setRows(imp.draft_json.items.map(toRow));
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setOk(null);
    const ext = EXT[file.type];
    if (!ext) {
      setError('Formato no permitido. Usa JPEG, PNG o WEBP.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('La imagen supera 5 MB.');
      return;
    }
    setBusy(true);
    setDraft(null);
    setRows(null);
    try {
      const path = `${uid}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('catalog-imports').upload(path, file, {
        contentType: file.type,
      });
      if (upErr) throw upErr;
      const { data, error: insErr } = await supabase
        .from('catalog_imports')
        .insert({ supplier_id: uid, storage_path: path })
        .select('id')
        .single();
      if (insErr) throw insErr;
      const id = (data as { id: string }).id;
      setImportId(id);
      await runExtraction(id);
    } catch (err) {
      setError(`La lectura con IA falló: ${errMsg(err)}. Puedes seguir agregando productos a mano.`);
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (!importId) return;
    setBusy(true);
    setError(null);
    try {
      await runExtraction(importId);
    } catch (err) {
      setError(`La lectura con IA falló: ${errMsg(err)}.`);
    } finally {
      setBusy(false);
    }
  }

  function update(i: number, field: keyof Row, value: string) {
    setRows((prev) => (prev ? prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)) : prev));
  }

  function remove(i: number) {
    setRows((prev) => (prev ? prev.filter((_, idx) => idx !== i) : prev));
  }

  async function publish() {
    if (!importId || !rows) return;
    setError(null);
    setOk(null);
    const items: Record<string, unknown>[] = [];
    for (const [i, r] of rows.entries()) {
      const cents = pesosToCents(r.price);
      const min = Number(r.min_qty);
      const st = Number(r.stock);
      if (!r.title.trim() || !r.unit.trim() || !(r.category in CATEGORY_LABELS)) {
        setError(`Fila ${i + 1}: revisa título, categoría y unidad.`);
        return;
      }
      if (!Number.isInteger(min) || min <= 0) {
        setError(`Fila ${i + 1}: el mínimo debe ser un entero mayor a 0.`);
        return;
      }
      if (cents === null || cents <= 0) {
        setError(`Fila ${i + 1}: el precio debe ser mayor a 0.`);
        return;
      }
      if (!Number.isInteger(st) || st < 0) {
        setError(`Fila ${i + 1}: el stock debe ser un entero mayor o igual a 0.`);
        return;
      }
      items.push({ title: r.title.trim(), category: r.category, unit: r.unit.trim(), min_qty: min, price_cents: cents, stock_qty: st });
    }
    if (items.length === 0) {
      setError('No hay productos para publicar.');
      return;
    }
    setBusy(true);
    try {
      const n = await rpcOrThrow<number>('publish_import', { p_import_id: importId, p_items: items });
      setOk(`Se publicaron ${n} productos.`);
      setRows(null);
      setDraft(null);
      setImportId(null);
      onPublished();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const isFixture = draft?.source === 'fixture';

  return (
    <div className="stack">
      <h3>Importar lista de precios (foto)</h3>
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onFile} disabled={busy} />
      {busy && <p className="muted">Procesando…</p>}
      {error && (
        <div className="alert error">
          {error}
          {importId && !busy && (
            <button type="button" className="secondary" onClick={retry}>
              Reintentar lectura
            </button>
          )}
        </div>
      )}
      {ok && <div className="alert ok">{ok}</div>}

      {rows && draft && (
        <>
          {isFixture ? (
            <div className="alert warn">Modo fixture (sin IA real). Revisa los datos antes de publicar.</div>
          ) : (
            <div className="alert warn">Borrador generado por IA — revisa antes de publicar</div>
          )}
          {draft.warnings && draft.warnings.length > 0 && (
            <ul className="small">
              {draft.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {rows.length === 0 && <p className="muted">El borrador no tiene productos.</p>}
          {rows.map((r, i) => (
            <div key={i} className="card import-row">
              <input aria-label="Título" value={r.title} onChange={(e) => update(i, 'title', e.target.value)} />
              <select aria-label="Categoría" value={r.category} onChange={(e) => update(i, 'category', e.target.value)}>
                {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <input aria-label="Unidad" value={r.unit} onChange={(e) => update(i, 'unit', e.target.value)} />
              <input aria-label="Mínimo" inputMode="numeric" value={r.min_qty} onChange={(e) => update(i, 'min_qty', e.target.value)} />
              <input aria-label="Precio MXN" inputMode="decimal" value={r.price} onChange={(e) => update(i, 'price', e.target.value)} />
              <input aria-label="Stock" inputMode="numeric" value={r.stock} onChange={(e) => update(i, 'stock', e.target.value)} />
              {r.warnings.length > 0 && <div className="small warn-text">{r.warnings.join(' · ')}</div>}
              <button type="button" className="link" onClick={() => remove(i)}>
                Quitar
              </button>
            </div>
          ))}
          <button type="button" onClick={publish} disabled={busy || rows.length === 0}>
            Publicar
          </button>
        </>
      )}
    </div>
  );
}
