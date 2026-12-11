import { describe, expect, it } from 'vitest';
import { validateDraft } from '../../supabase/functions/_shared/catalog/schema.ts';

describe('validateDraft', () => {
  it('turns invalid optional fields into nulls with warnings', () => {
    const out = validateDraft({
      items: [
        {
          title: 'Caja 40x30',
          category: 'juguetes',
          unit: null,
          min_qty: 0,
          price_cents: 20.5,
          stock_qty: -3,
          warnings: ['letra borrosa'],
        },
      ],
      warnings: [],
    });
    expect(out.items).toHaveLength(1);
    const [item] = out.items;
    expect(item.title).toBe('Caja 40x30');
    expect(item.category).toBeNull();
    expect(item.unit).toBeNull();
    expect(item.min_qty).toBeNull();
    expect(item.price_cents).toBeNull();
    expect(item.stock_qty).toBeNull();
    expect(item.warnings.length).toBeGreaterThanOrEqual(5);
    expect(item.warnings).toContain('letra borrosa');
  });

  it('drops items without a title and warns', () => {
    const out = validateDraft({ items: [{ title: '  ', price_cents: 100 }, { title: 'Bolsa', price_cents: 500 }] });
    expect(out.items.map((i) => i.title)).toEqual(['Bolsa']);
    expect(out.warnings.length).toBe(1);
  });

  it('rejects malformed model output without throwing', () => {
    for (const bad of [null, 'texto', 42, {}, { items: 'no' }]) {
      const out = validateDraft(bad);
      expect(out.items).toEqual([]);
      expect(out.warnings.length).toBeGreaterThan(0);
    }
  });
});
