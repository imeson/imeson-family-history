// Lifelines horizon data for /insights/: one horizontal bar per dated ancestor,
// earliest at the bottom, climbing toward the present. Living people are omitted.

import { collectAncestors } from './migrations.mjs';

function yearOf(d) {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : null;
}

/**
 * @returns {{ people: object[], sides: object[], yearMin: number, yearMax: number }}
 */
export function computeLifelines(people, sides) {
  const thisYear = new Date().getFullYear();
  const sideSets = (sides || []).map(s => ({
    key: s.key,
    name: s.name,
    slug: s.slug || s.key,
    color: s.color,
    ids: collectAncestors(people, s.root),
  }));

  function sideOf(id) {
    const on = sideSets.filter(s => s.ids.has(id));
    return on.length > 1 ? 'both' : on.length ? on[0].key : 'neither';
  }

  const rows = [];
  const seen = new Set();
  for (const s of sideSets) {
    for (const id of s.ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const p = people.get(id);
      if (!p || p.living) continue;
      const birth = yearOf(p.birth?.date);
      const death = yearOf(p.death?.date);
      if (birth == null && death == null) continue;
      let from = birth ?? death;
      let to = death ?? birth;
      if (to < from) [from, to] = [to, from];
      // Cap open-ended lives at "now" for chart scale only.
      if (birth != null && death == null) to = Math.min(birth + 95, thisYear);
      if (birth == null && death != null) from = Math.max(death - 80, 1500);
      rows.push({
        id: p.id,
        name: p.name,
        side: sideOf(p.id),
        conf: p.confidence === 'C' || p.confidence === 'P' ? p.confidence : 'U',
        birth,
        death,
        from,
        to,
        known: birth != null && death != null ? 'both' : birth != null ? 'birth' : 'death',
        order: birth ?? (death - 60),
      });
    }
  }

  rows.sort((a, b) => b.order - a.order || b.to - a.to || a.name.localeCompare(b.name, 'en'));
  const years = rows.flatMap(r => [r.from, r.to]);
  return {
    people: rows,
    sides: sideSets.map(s => ({ key: s.key, name: s.name, slug: s.slug, color: s.color })),
    yearMin: years.length ? Math.min(...years) : 1650,
    yearMax: years.length ? Math.max(...years) : thisYear,
  };
}
