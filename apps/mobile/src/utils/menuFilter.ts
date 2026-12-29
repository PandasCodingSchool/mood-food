// Search inside one restaurant's menu, on the menu already loaded (no network): every typed word must appear in the
// item's name or description, ignoring case and accents. Sections keep their order; empty ones drop out.
import type { MenuItem } from '../services/swiggyOrder';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterMenu<S extends { title: string; items: MenuItem[] }>(sections: S[], query: string): S[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections
    .map((s) => ({ ...s, items: s.items.filter((it) => {
      const text = fold(`${it.name} ${it.description ?? ''}`);
      return words.every((w) => text.includes(w));
    }) }))
    .filter((s) => s.items.length > 0);
}
