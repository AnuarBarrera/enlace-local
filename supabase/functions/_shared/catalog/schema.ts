// Pure TypeScript validator for the model's catalog draft. No runtime or npm imports.

export const DRAFT_CATEGORIES = ['empaques', 'textiles', 'no_perecedero'] as const;
export type DraftCategory = (typeof DRAFT_CATEGORIES)[number];

export interface DraftItem {
  title: string;
  category: DraftCategory | null;
  unit: string | null;
  min_qty: number | null;
  price_cents: number | null;
  stock_qty: number | null;
  warnings: string[];
}

export interface ValidatedDraft {
  items: DraftItem[];
  warnings: string[];
}

const TITLE_MAX = 200;
const UNIT_MAX = 40;

const isPositiveInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const isNonNegativeInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * Validates untrusted model output. Invalid optional fields become null with a warning;
 * items without a usable title are dropped. Never throws.
 */
export function validateDraft(x: unknown): ValidatedDraft {
  const topWarnings: string[] = [];
  const raw = (x as { items?: unknown; warnings?: unknown } | null)?.items;
  if (!x || typeof x !== 'object' || !Array.isArray(raw)) {
    return { items: [], warnings: ['Respuesta del modelo inválida: sin lista de productos'] };
  }
  const extra = (x as { warnings?: unknown }).warnings;
  if (Array.isArray(extra)) {
    for (const w of extra) if (typeof w === 'string') topWarnings.push(w.slice(0, 300));
  }

  const items: DraftItem[] = [];
  for (const entry of raw) {
    const warnings: string[] = [];
    const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;

    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, TITLE_MAX) : '';
    if (!title) {
      topWarnings.push('Un producto sin título fue descartado');
      continue;
    }

    let category: DraftCategory | null = null;
    if (typeof obj.category === 'string' && (DRAFT_CATEGORIES as readonly string[]).includes(obj.category)) {
      category = obj.category as DraftCategory;
    } else {
      warnings.push('Categoría no reconocida: revisar manualmente');
    }

    let unit: string | null = null;
    if (typeof obj.unit === 'string' && obj.unit.trim()) {
      unit = obj.unit.trim().slice(0, UNIT_MAX);
    } else {
      warnings.push('Unidad no visible: revisar manualmente');
    }

    let min_qty: number | null = null;
    if (isPositiveInt(obj.min_qty)) min_qty = obj.min_qty;
    else warnings.push('Cantidad mínima no visible o inválida');

    let price_cents: number | null = null;
    if (isPositiveInt(obj.price_cents)) price_cents = obj.price_cents;
    else warnings.push('Precio no visible o inválido: revisar manualmente');

    let stock_qty: number | null = null;
    if (obj.stock_qty === null || obj.stock_qty === undefined) stock_qty = null;
    else if (isNonNegativeInt(obj.stock_qty)) stock_qty = obj.stock_qty;
    else warnings.push('Existencias inválidas: descartadas');

    const modelWarnings = Array.isArray(obj.warnings)
      ? obj.warnings.filter((w): w is string => typeof w === 'string').map((w) => w.slice(0, 300))
      : [];

    items.push({
      title,
      category,
      unit,
      min_qty,
      price_cents,
      stock_qty,
      warnings: [...warnings, ...modelWarnings],
    });
  }

  return { items, warnings: topWarnings };
}
