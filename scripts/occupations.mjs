// Parse trades and occupations from facts and notes at build time.
// Zero external APIs — everything comes from existing YAML.

import { collectSide } from './insights.mjs';

const ROLE_RULES = [
  { key: 'farmer', label: 'Farmers / Hemmansägare', patterns: [/\bfarmer\b/i, /\bhemmansägare\b/i, /\bh\.?\s*eg(?:are|\.?)\b/i, /\bbonde\b/i, /\bplanter\b/i, /\bagricultur/i, /\bfarm\s*owner\b/i] },
  { key: 'teacher', label: 'Teachers', patterns: [/\bteacher\b/i, /\bschoolmaster\b/i, /\bschool\s*teacher\b/i, /\binstructor\b/i] },
  { key: 'weaver', label: 'Weavers', patterns: [/\bweaver\b/i, /\bhandloom\b/i, /\bweaving\b/i] },
  { key: 'blacksmith', label: 'Blacksmiths / Smiths', patterns: [/\bblacksmith\b/i, /\bsmeden\b/i, /\bsmith\b/i, /\bferrier\b/i] },
  { key: 'stockinger', label: 'Stockingers', patterns: [/\bstockinger\b/i, /\bframework\s*knitter\b/i, /\bhosier\b/i] },
  { key: 'carpenter', label: 'Carpenters', patterns: [/\bcarpenter\b/i, /\bjoiner\b/i, /\bcabinet\s*maker\b/i] },
  { key: 'shoemaker', label: 'Shoemakers', patterns: [/\bshoemaker\b/i, /\bcobbler\b/i, /\bbootmaker\b/i] },
  { key: 'soldier', label: 'Soldiers', patterns: [/\bsoldier\b/i, /\bprivate\b/i, /\bsergeant\b/i, /\bcorporal\b/i, /\benlisted\b/i, /\binfantry\b/i, /\bcavalry\b/i] },
  { key: 'minister', label: 'Ministers', patterns: [/\bminister\b/i, /\bpastor\b/i, /\bpreacher\b/i, /\bclergyman\b/i, /\breverend\b/i, /\bpriest\b/i] },
  { key: 'tailor', label: 'Tailors', patterns: [/\btailor\b/i, /\btailoress\b/i, /\bclothier\b/i, /\btaylor\b/i] },
  { key: 'merchant', label: 'Merchants / Grocers', patterns: [/\bmerchant\b/i, /\bgrocer\b/i, /\bstorekeeper\b/i, /\bshopkeeper\b/i, /\btrader\b/i] },
  { key: 'miner', label: 'Miners', patterns: [/\bminer\b/i, /\bmining\b/i, /\bcollier\b/i] },
  { key: 'sailor', label: 'Sailors / Mariners', patterns: [/\bsailor\b/i, /\bmariner\b/i, /\bseaman\b/i, /\bshipwright\b/i] },
  { key: 'miller', label: 'Millers', patterns: [/\bmiller\b/i, /\bmillwright\b/i] },
  { key: 'labourer', label: 'Labourers', patterns: [/\blabou?rer\b/i, /\bdräng(?:en)?\b/i, /\bfarm\s*hand\b/i, /\bvan\s*-?\s*man\b/i] },
];

function yearOf(d) {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : null;
}

function collectText(p) {
  const parts = [];
  for (const f of p.facts || []) {
    const type = String(f.type || '');
    const text = String(f.text || '');
    if (/occupation|census|residence|military/i.test(type) || /occupation/i.test(type)) {
      parts.push({ text: type + ' ' + text, source: 'fact', type, raw: text });
    } else if (/occupation|farmer|teacher|weaver|smith|tailor|minister|soldier|carpenter|shoemaker|stockinger|hemmansägare|bonde|smeden/i.test(text)) {
      parts.push({ text, source: 'fact', type, raw: text });
    }
  }
  if (p.notes) parts.push({ text: String(p.notes), source: 'notes', type: null, raw: String(p.notes) });
  return parts;
}

function matchRoles(text) {
  const found = [];
  for (const rule of ROLE_RULES) {
    for (const re of rule.patterns) {
      if (re.test(text)) {
        found.push(rule.key);
        break;
      }
    }
  }
  return found;
}

/** Extract a short display label from an Occupation fact, else first matching role label. */
function displayTrade(chunks, roleKeys) {
  for (const c of chunks) {
    if (c.source === 'fact' && /occupation/i.test(c.type || '')) {
      const raw = String(c.raw || '').trim();
      if (!raw) continue;
      // First clause / before parenthesis often holds the trade name.
      const short = raw.split(/[;(]/)[0].replace(/\s+/g, ' ').trim();
      if (short && short.length <= 80) return short;
    }
  }
  const first = ROLE_RULES.find(r => roleKeys.includes(r.key));
  return first ? first.label.replace(/\s*\/.*$/, '') : 'Trade recorded';
}

function rolesFromPeople(personRows) {
  const byRole = new Map(ROLE_RULES.map(r => [r.key, { ...r, people: [] }]));
  for (const row of personRows) {
    for (const key of row.roles) {
      if (key === '_other') continue;
      const bucket = byRole.get(key);
      if (bucket && !bucket.people.some(x => x.id === row.id)) {
        bucket.people.push({ id: row.id, name: row.name, trade: row.trade, sides: row.sides });
      }
    }
  }
  return ROLE_RULES.map(r => {
    const b = byRole.get(r.key);
    return {
      key: r.key,
      label: r.label,
      count: b.people.length,
      people: b.people.sort((a, c) => a.name.localeCompare(c.name, 'en')),
    };
  }).filter(r => r.count > 0)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'));
}

function viewStats(personRows) {
  return {
    roles: rolesFromPeople(personRows),
    people: personRows,
    total: personRows.length,
  };
}

/**
 * Occupations for Insights. Living people are omitted (privacy).
 * Side membership uses collectSide, the same helper as Age at death over time:
 * a person can belong to one side, both, or neither.
 * Returns { people, sides, views: { combined, [sideKey]: { roles, people, total } } }
 */
export function computeOccupations(people, sides) {
  const sideSets = (sides || []).map(s => ({
    key: s.key,
    name: s.name,
    color: s.color,
    ids: collectSide(people, s.root),
  }));

  function sidesOf(id) {
    return sideSets.filter(s => s.ids.has(id)).map(s => s.key);
  }

  const personRows = [];

  for (const p of people.values()) {
    if (p.living) continue;
    const chunks = collectText(p);
    if (!chunks.length) continue;
    const blob = chunks.map(c => c.text).join('\n');
    const roles = matchRoles(blob);
    const hasOccFact = (p.facts || []).some(f => /occupation/i.test(f.type || ''));
    if (!roles.length && !hasOccFact) continue;

    const trade = displayTrade(chunks, roles);
    personRows.push({
      id: p.id,
      name: p.name,
      sides: sidesOf(p.id),
      trade,
      roles: roles.length ? roles : ['_other'],
      year: yearOf(p.birth?.date),
    });
  }

  personRows.sort((a, b) => a.name.localeCompare(b.name, 'en'));

  const views = { combined: viewStats(personRows) };
  for (const s of sideSets) {
    views[s.key] = viewStats(personRows.filter(r => r.sides.includes(s.key)));
  }

  return {
    people: personRows,
    sides: sideSets.map(s => ({ key: s.key, name: s.name, color: s.color })),
    views,
  };
}
