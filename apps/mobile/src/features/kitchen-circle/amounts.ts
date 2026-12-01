const FRACTIONS: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

/** Same rule as the read-aloud text (api speech.ts kitchenAmount): ¼-step fractions under 10, whole numbers above, ⅛ for a pinch. */
export const kitchenAmount = (q: number) => {
  if (q >= 10) return String(Math.round(q));
  const quarters = Math.round(q * 4) / 4;
  if (quarters === 0) return q > 0 ? '⅛' : '0';
  const whole = Math.floor(quarters);
  const part = FRACTIONS[quarters - whole] ?? '';
  return whole && part ? `${whole}${part}` : part || String(whole);
};

const SPOON_ML_LIMIT = 60;

/**
 * A grocery quantity as a home cook reads it. Spoon measures are stored as millilitres, so small
 * volumes go back to tsp / tbsp ("35 ml" salt → "2¼ tbsp"); grams and millilitres are whole numbers;
 * spoons, cups and counts use kitchen fractions.
 */
export const groceryAmount = (quantity: number | null, unit: string | null) => {
  if (quantity == null) return 'as needed';
  if (unit === 'ml' && quantity > 0 && quantity < SPOON_ML_LIMIT) {
    return quantity < 15 ? `${kitchenAmount(quantity / 5)} tsp` : `${kitchenAmount(quantity / 15)} tbsp`;
  }
  if (unit === 'g' || unit === 'ml') return `${quantity > 0 ? Math.max(1, Math.round(quantity)) : 0} ${unit}`;
  if (unit === 'kg' || unit === 'l') return `${Number(quantity.toFixed(2))} ${unit}`;
  const label = unit === 'piece' && quantity !== 1 ? 'pieces' : unit ?? '';
  return `${kitchenAmount(quantity)} ${label}`.trim();
};
