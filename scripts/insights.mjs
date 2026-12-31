// Insights page: first names, birth surnames, pedigree-by-nation, military.
// Parsing lives here so the people-index ?first= filter uses the same given-name rules.

import { FLAG_META } from './origin.mjs';

const TITLES = /^(?:Dr|Rev(?:\.?\s*Dr)?|Pastor|Mrs|Mr|Miss|Ms|Prof)\.?\s+/i;
const SUFFIX = /\s+(?:Jr\.?|Sr\.?|II|III|IV)\.?$/i;
const PATRONYMIC = /(?:sson|dotter)$/i;
// Name rules that only fit one family come from data/names.yaml:
//   farm_names               names in brackets that are farm names, so they count as the surname
//   given_names_in_brackets  names in brackets that are other forms of the given name
//   surname_spellings        spellings counted as one surname: { name, variants }
const nameKey = s => String(s || '').toLowerCase().replace(/[\s-]+/g, ' ').trim();

export function compileNameRules(doc) {
  const spellings = new Map();
  for (const r of doc?.surname_spellings || []) for (const v of [r.name, ...(r.variants || [])]) spellings.set(nameKey(v), r.name);
  const lower = list => new Set((list || []).map(x => String(x).toLowerCase()));
  return { spellings, farmNames: lower(doc?.farm_names), givenNames: lower(doc?.given_names_in_brackets) };
}
const NO_RULES = compileNameRules(null);

export function firstGivenName(name) {
  let s = String(name || '').trim();
  if (!s) return null;
  s = s.replace(TITLES, '');
  // François(-Xavier) → François-Xavier
  s = s.replace(/(\p{L})\(-(\p{L}+)\)/gu, '$1-$2');
  s = s.replace(/"[^"]*"/g, ' ');
  const beforeParen = s.split('(')[0].trim();
  if (/\bchild\b/i.test(beforeParen)) return null;
  s = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const orM = s.match(/^(\S+)\s+or\s+/i);
  if (orM) return orM[1];
  const tok = s.split(' ')[0];
  if (!tok || /^child$/i.test(tok)) return null;
  return tok;
}

export function behindTheNameSlug(first) {
  return String(first || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z-]+/g, '');
}

function isPatronymic(s) {
  return PATRONYMIC.test(String(s || ''));
}

function isGivenParens(inner, rules) {
  const raw = String(inner || '').trim();
  if (!raw) return false;
  if (/\?/.test(raw)) return true;
  if (/^or\s+/i.test(raw)) return true;
  if (raw.startsWith('-')) return true;
  if (/\b(?:Jr|Sr)\.?\b/i.test(raw) && !/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+$/.test(raw.replace(/\s+(?:Jr|Sr)\.?$/i, ''))) {
    // "Andrew Sr." is a nickname; a real maiden name would not be "Andrew Sr."
    if (/^(?:Andrew|John|William|Henry|George)\s+Sr\.?$/i.test(raw)) return true;
  }
  if (/^the younger$/i.test(raw)) return true;
  const t = raw.toLowerCase().replace(/\?/g, '');
  return rules.givenNames.has(t);
}

function isFarmName(inner, rules) {
  const t = String(inner || '').trim().toLowerCase();
  return rules.farmNames.has(t);
}

export function normalizeSurname(s, rules = NO_RULES) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return rules.spellings.get(nameKey(t)) || t;
}

function lastToken(s) {
  const parts = String(s || '').trim().split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function surnameFromPlain(name, rules) {
  let s = String(name || '').replace(/\s+/g, ' ').trim().replace(SUFFIX, '').trim();
  const parts = s.split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return null;
  if (/^child$/i.test(parts[parts.length - 1]) && parts.length >= 2) {
    return normalizeSurname(parts[parts.length - 2], rules);
  }
  const lastTwo = parts.slice(-2).join(' ');
  // A two-word surname listed in the spelling rules.
  if (rules.spellings.has(nameKey(lastTwo))) return rules.spellings.get(nameKey(lastTwo));
  const sur = parts[parts.length - 1];
  if (isPatronymic(sur)) return null;
  if (parts.length >= 3 && isPatronymic(parts[parts.length - 2])) return normalizeSurname(sur, rules);
  return normalizeSurname(sur, rules);
}

/**
 * Birth surname for Insights. Returns a string, or null to omit (patronymic-only
 * with no farm name, unknown maiden, given-name-only).
 */
export function birthSurname(p, rules = NO_RULES) {
  let name = String(p?.name || '').replace(/"[^"]*"/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return null;

  const born = name.match(/\(born\s+([^)]+)\)/i);
  if (born) return normalizeSurname(born[1].trim(), rules);

  if (/\(maiden name unknown\)/i.test(name)) return null;
  if (/\(maiden name uncertain/i.test(name)) {
    name = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    return surnameFromPlain(name, rules);
  }

  name = name.replace(/\s*\((?:of |indexed )[^)]*\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(SUFFIX, '').trim();

  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*(.*)$/);
  if (m) {
    const before = m[1].trim();
    const inner = m[2].trim();
    const after = m[3].trim();
    if (isGivenParens(inner, rules)) {
      return surnameFromPlain((before + ' ' + after).trim(), rules);
    }
    if (after) {
      // First (Maiden) Married — maiden is the birth surname.
      return normalizeSurname(inner, rules);
    }
    if (isFarmName(inner, rules) || isPatronymic(lastToken(before))) {
      const beforeParts = before.split(/\s+/).filter(Boolean);
      // "Matts Wilhelm Mattsson Nissilä (Havila)" — keep Nissilä, not the extra farm note.
      if (isFarmName(inner, rules) && beforeParts.length >= 3 && !isPatronymic(lastToken(before))) {
        return surnameFromPlain(before, rules);
      }
      return normalizeSurname(inner, rules);
    }
    return surnameFromPlain(before, rules);
  }
  return surnameFromPlain(name, rules);
}

export function computeFirstNames(people) {
  const map = new Map(); // first -> { name, count, ids }
  let unnamed = 0;
  for (const p of people.values()) {
    const first = firstGivenName(p.name);
    if (!first) { unnamed++; continue; }
    const cur = map.get(first) || { name: first, count: 0, ids: [] };
    cur.count++;
    cur.ids.push(p.id);
    map.set(first, cur);
  }
  const list = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { list, unnamed };
}

export function computeSurnames(people, rules) {
  const map = new Map();
  let skippedPatronymic = 0;
  for (const p of people.values()) {
    const sur = birthSurname(p, rules);
    if (!sur) {
      const n = String(p.name || '');
      if (isPatronymic(lastToken(n.replace(/\s*\([^)]*\)\s*/g, ' ')))) skippedPatronymic++;
      continue;
    }
    const cur = map.get(sur) || { name: sur, count: 0 };
    cur.count++;
    map.set(sur, cur);
  }
  const list = [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
  return { list, skippedPatronymic };
}

function originKnown(o) {
  return !!(o?.show && (o.confidence === 'C' || o.confidence === 'P') && o.flag);
}

/**
 * Direct-ancestor pedigree shares for `rootId`.
 * Walk father/mother, 1/2 per generation, carrying the last C/P origin flag
 * down to the deepest ancestor on each line who has one. Missing parents keep
 * that last known origin; if none, the share is "Not yet traced".
 */
export function computeAncestry(people, origins, rootId) {
  const buckets = new Map(); // flag | '_untraced' -> { share, gfr, people: Map }

  function add(known, share, atId) {
    const flag = known ? known.o.flag : '_untraced';
    let b = buckets.get(flag);
    if (!b) { b = { share: 0, gfr: 0, people: new Map() }; buckets.set(flag, b); }
    b.share += share;
    if (known?.o.gfr) b.gfr += share;
    const pid = known ? known.id : atId;
    if (pid && people.has(pid) && !people.get(pid).living) {
      const rec = b.people.get(pid) || { id: pid, share: 0, gfr: 0 };
      rec.share += share;
      if (known?.o.gfr) rec.gfr += share;
      b.people.set(pid, rec);
    }
  }

  function walk(id, share, lastKnown) {
    const p = people.get(id);
    if (!p) { add(lastKnown, share, null); return; }
    const o = origins.get(id);
    const known = originKnown(o) ? { id, o } : lastKnown;
    const f = p.parents?.father, m = p.parents?.mother;
    const fOk = f && people.has(f);
    const mOk = m && people.has(m);
    if (!fOk && !mOk) { add(known, share, id); return; }
    if (fOk) walk(f, share / 2, known);
    else add(known, share / 2, id);
    if (mOk) walk(m, share / 2, known);
    else add(known, share / 2, id);
  }

  walk(rootId, 1, null);

  let sum = 0;
  const nations = [];
  for (const [flag, b] of buckets) {
    sum += b.share;
    const meta = FLAG_META[flag];
    const peopleList = [...b.people.values()]
      .sort((a, c) => c.share - a.share || people.get(a.id).name.localeCompare(people.get(c.id).name, 'en'));
    nations.push({
      flag,
      untraced: flag === '_untraced',
      label: flag === '_untraced' ? 'Not yet traced' : (meta?.short || flag),
      share: b.share,
      gfrShare: b.gfr,
      people: peopleList,
    });
  }
  nations.sort((a, b) => b.share - a.share || a.label.localeCompare(b.label, 'en'));

  // Round top-level percents (GFR is a sub-line, not added) so displayed values sum to 100.
  const hundredths = nations.map(n => Math.floor(n.share * 10000 + 1e-9));
  let rem = 10000 - hundredths.reduce((a, b) => a + b, 0);
  const order = nations.map((n, i) => ({ i, frac: n.share * 10000 - hundredths[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < rem; k++) hundredths[order[k].i] += 1;
  for (let i = 0; i < nations.length; i++) {
    nations[i].pct = hundredths[i] / 100;
    nations[i].gfrPct = Math.round(nations[i].gfrShare * 10000) / 100;
  }

  return { nations, sum };
}

function yearOf(d) {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : 9999;
}

const AMBIGUOUS_DATE = /\b(?:about|abt\.?|circa|c\.|before|bef\.?|after|aft\.?|between|bet\.?|or|by|estimated|est\.?|say|possibly|probably)\b|\?|\//;
const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Parse a date string into { year, month?, day? } when it is specific enough
 * for an age. Rejects about/before/after/or/by ranges and multi-year strings.
 */
export function parseVerifiableDate(raw) {
  const s = String(raw ?? '').trim();
  if (!s || AMBIGUOUS_DATE.test(s)) return null;
  const years = s.match(/\b(1[0-9]{3}|20[0-9]{2})\b/g);
  if (!years || years.length !== 1) return null;
  const year = +years[0];
  let month = null, day = null;
  const dmy = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})\b/);
  const mdy = s.match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (dmy) {
    const mo = MONTHS[dmy[2].toLowerCase()];
    if (mo) { day = +dmy[1]; month = mo; }
  } else if (mdy) {
    const mo = MONTHS[mdy[1].toLowerCase()];
    if (mo) { month = mo; day = +mdy[2]; }
  }
  if (month != null && (day < 1 || day > 31)) return { year };
  return month != null && day != null ? { year, month, day } : { year };
}

/** Completed years of age at death when both dates are verifiable. */
export function ageAtDeath(birthRaw, deathRaw) {
  const b = parseVerifiableDate(birthRaw);
  const d = parseVerifiableDate(deathRaw);
  if (!b || !d) return null;
  let age = d.year - b.year;
  if (b.month != null && b.day != null && d.month != null && d.day != null) {
    if (d.month < b.month || (d.month === b.month && d.day < b.day)) age--;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

export function computeOldestMember(people) {
  let best = null;
  for (const p of people.values()) {
    if (p.living) continue;
    const age = ageAtDeath(p.birth?.date, p.death?.date);
    if (age == null) continue;
    if (
      !best
      || age > best.age
      || (age === best.age && String(p.name).localeCompare(String(best.name), 'en') < 0)
    ) {
      best = { id: p.id, name: p.name, age };
    }
  }
  return best;
}

/**
 * Parent pair (or single parent) with the most recorded children in `people`.
 * Children and parents must all be present in the map (tab subset).
 */
export function computeLargestFamily(people) {
  const buckets = new Map(); // key -> { parentIds, childIds: Set }
  for (const p of people.values()) {
    const f = p.parents?.father, m = p.parents?.mother;
    const fOk = f && people.has(f);
    const mOk = m && people.has(m);
    if (!fOk && !mOk) continue;
    let key, parentIds;
    if (fOk && mOk) {
      parentIds = [f, m].sort((a, b) => a.localeCompare(b));
      key = parentIds.join('|');
    } else {
      parentIds = [fOk ? f : m];
      key = parentIds[0];
    }
    let b = buckets.get(key);
    if (!b) { b = { parentIds, childIds: new Set() }; buckets.set(key, b); }
    b.childIds.add(p.id);
  }
  let best = null;
  for (const b of buckets.values()) {
    const count = b.childIds.size;
    const parents = b.parentIds.map(id => ({ id, name: people.get(id).name }));
    const label = parents.map(x => x.name).join(' & ');
    if (
      !best
      || count > best.childCount
      || (count === best.childCount && label.localeCompare(best.label, 'en') < 0)
    ) {
      best = { parents, childCount: count, label };
    }
  }
  return best;
}

export function computeMilitary(people) {
  const confirmed = [];
  const possible = [];
  for (const p of people.values()) {
    if (p.living) continue;
    const mil = p.military && typeof p.military === 'object' ? p.military : null;
    const fact = (p.facts || []).find(f => f.type === 'Military');
    if (!mil && !fact) continue;
    const conflict = (mil?.conflict && String(mil.conflict).trim())
      || (fact?.text ? String(fact.text).trim() : '');
    const note = mil?.note ? String(mil.note).trim() : '';
    const row = { id: p.id, name: p.name, conflict, note, year: yearOf(p.birth?.date) };
    if (mil?.possible) possible.push(row);
    else confirmed.push(row);
  }
  confirmed.sort((a, b) => a.year - b.year || a.name.localeCompare(b.name, 'en'));
  possible.sort((a, b) => a.year - b.year || a.name.localeCompare(b.name, 'en'));
  return { confirmed, possible };
}

export function validateMilitary(p, where, errors) {
  if (p.military === undefined) return;
  const m = p.military;
  if (!m || typeof m !== 'object' || Array.isArray(m)) {
    errors.push(where + ': military must be a mapping with conflict, possible, and/or note');
    return;
  }
  const allowed = new Set(['conflict', 'possible', 'note']);
  for (const k of Object.keys(m)) {
    if (!allowed.has(k)) errors.push(where + '.military: unknown field "' + k + '"');
  }
  if (m.conflict !== undefined && typeof m.conflict !== 'string') {
    errors.push(where + '.military.conflict must be a string');
  }
  if (m.note !== undefined && typeof m.note !== 'string') {
    errors.push(where + '.military.note must be a string');
  }
  if (m.possible !== undefined && typeof m.possible !== 'boolean') {
    errors.push(where + '.military.possible must be true or false');
  }
  if (!m.conflict && !m.note) {
    errors.push(where + '.military needs a conflict (short label) or note');
  }
}

/**
 * People on one spouse's "side": the root, all ancestors, all descendants of
 * those ancestors (collateral lines), plus spouses / co-parents one hop out
 * (so the couple and shared children appear on both sides without pulling in
 * the other spouse's ancestry).
 */
export function collectSide(people, rootId) {
  const children = new Map();
  for (const p of people.values()) {
    for (const r of ['father', 'mother']) {
      const par = p.parents?.[r];
      if (!par) continue;
      if (!children.has(par)) children.set(par, []);
      children.get(par).push(p.id);
    }
  }

  const blood = new Set();
  function walkUp(id) {
    if (!id || !people.has(id) || blood.has(id)) return;
    blood.add(id);
    const p = people.get(id);
    walkUp(p.parents?.father);
    walkUp(p.parents?.mother);
  }
  walkUp(rootId);

  const side = new Set(blood);
  const queue = [...blood];
  while (queue.length) {
    const id = queue.pop();
    for (const c of children.get(id) || []) {
      if (side.has(c)) continue;
      side.add(c);
      queue.push(c);
    }
  }

  const out = new Set(side);
  for (const id of side) {
    const p = people.get(id);
    for (const s of p?.spouses || []) {
      if (s.person && people.has(s.person)) out.add(s.person);
    }
  }
  for (const p of people.values()) {
    for (const s of p.spouses || []) {
      if (s.person && side.has(s.person)) out.add(p.id);
    }
    const f = p.parents?.father, m = p.parents?.mother;
    if (f && m && people.has(f) && people.has(m)) {
      if (side.has(f)) out.add(m);
      if (side.has(m)) out.add(f);
    }
  }
  return out;
}

export function filterPeople(people, idSet) {
  const m = new Map();
  for (const id of idSet) {
    if (people.has(id)) m.set(id, people.get(id));
  }
  return m;
}

/** 50/50 average of two pedigree share maps (e.g. children's combined ancestry). */
export function averageAncestry(a, b) {
  const flags = new Set([
    ...a.nations.map(n => n.flag),
    ...b.nations.map(n => n.flag),
  ]);
  const byA = new Map(a.nations.map(n => [n.flag, n]));
  const byB = new Map(b.nations.map(n => [n.flag, n]));
  const nations = [];
  let sum = 0;
  for (const flag of flags) {
    const na = byA.get(flag);
    const nb = byB.get(flag);
    const share = ((na?.share || 0) + (nb?.share || 0)) / 2;
    const gfrShare = ((na?.gfrShare || 0) + (nb?.gfrShare || 0)) / 2;
    sum += share;
    const peopleMap = new Map();
    for (const src of [na, nb]) {
      for (const r of src?.people || []) {
        const cur = peopleMap.get(r.id) || { id: r.id, share: 0, gfr: 0 };
        cur.share += (r.share || 0) / 2;
        cur.gfr += (r.gfr || 0) / 2;
        peopleMap.set(r.id, cur);
      }
    }
    const meta = FLAG_META[flag];
    nations.push({
      flag,
      untraced: flag === '_untraced',
      label: flag === '_untraced' ? 'Not yet traced' : (meta?.short || flag),
      share,
      gfrShare,
      people: [...peopleMap.values()].sort((x, y) => y.share - x.share || x.id.localeCompare(y.id)),
    });
  }
  nations.sort((x, y) => y.share - x.share || x.label.localeCompare(y.label, 'en'));

  const hundredths = nations.map(n => Math.floor(n.share * 10000 + 1e-9));
  let rem = 10000 - hundredths.reduce((s, n) => s + n, 0);
  const order = nations.map((n, i) => ({ i, frac: n.share * 10000 - hundredths[i] }))
    .sort((x, y) => y.frac - x.frac);
  for (let k = 0; k < rem; k++) hundredths[order[k].i] += 1;
  for (let i = 0; i < nations.length; i++) {
    nations[i].pct = hundredths[i] / 100;
    nations[i].gfrPct = Math.round(nations[i].gfrShare * 10000) / 100;
  }
  return { nations, sum };
}

/** Deepest direct-ancestor generation above `rootId` (root = 0). */
export function deepestGeneration(people, rootId) {
  let max = 0;
  function walk(id, g) {
    const p = people.get(id);
    if (!p) return;
    if (g > max) max = g;
    const f = p.parents?.father, m = p.parents?.mother;
    if (f) walk(f, g + 1);
    if (m) walk(m, g + 1);
  }
  if (people.has(rootId)) walk(rootId, 0);
  return max;
}

function collectSourceIds(p, into) {
  const add = (list) => { for (const s of list || []) if (s) into.add(s); };
  add(p.sources);
  for (const k of ['birth', 'death', 'burial']) if (p[k]) add(p[k].sources);
  if (p.parents) add(p.parents.sources);
  for (const s of p.spouses || []) if (s.marriage) add(s.marriage.sources);
  for (const f of p.facts || []) add(f.sources);
  for (const im of p.images || []) if (im.source) into.add(im.source);
  for (const a of p.audio || []) if (a.source) into.add(a.source);
  if (p.origin && typeof p.origin === 'object') add(p.origin.sources);
}

/**
 * Overall Insights stats for one tab: headcount, confidence mix, generations,
 * earliest deceased birth, unique sources, and pedigree-traced share.
 */
export function computeOverall(people, idSet, ancestry, generations) {
  const subset = idSet ? filterPeople(people, idSet) : people;
  const confidence = { C: 0, P: 0, U: 0 };
  for (const p of subset.values()) {
    const c = p.confidence === 'C' || p.confidence === 'P' || p.confidence === 'U' ? p.confidence : 'U';
    confidence[c]++;
  }
  const personCount = subset.size;

  let earliestBirth = null;
  for (const p of subset.values()) {
    if (p.living) continue;
    const y = yearOf(p.birth?.date);
    if (y === 9999) continue;
    if (
      !earliestBirth
      || y < earliestBirth.year
      || (y === earliestBirth.year && String(p.name).localeCompare(String(earliestBirth.name), 'en') < 0)
    ) {
      earliestBirth = { id: p.id, name: p.name, year: y };
    }
  }

  const sourceIds = new Set();
  for (const p of subset.values()) collectSourceIds(p, sourceIds);

  const untraced = (ancestry?.nations || []).find(n => n.untraced);
  const untracedPct = untraced ? untraced.pct : 0;
  // Same rounded percents as the ancestry chart so 100 − untraced matches the UI.
  const pedigreeTracedPct = Math.round((100 - untracedPct) * 100) / 100;
  const tracedNationCount = (ancestry?.nations || []).filter(n => !n.untraced).length;

  return {
    personCount,
    confidence,
    generations,
    earliestBirth,
    sourcesCited: sourceIds.size,
    pedigreeTracedPct,
    tracedNationCount,
    oldestMember: computeOldestMember(subset),
    largestFamily: computeLargestFamily(subset),
  };
}

export function computeInsights(people, origins, rootId, idSet = null, rules = NO_RULES) {
  const subset = idSet ? filterPeople(people, idSet) : people;
  const firstNames = computeFirstNames(subset);
  const surnames = computeSurnames(subset, rules);
  const ancestry = computeAncestry(people, origins, rootId);
  const military = computeMilitary(subset);
  const generations = deepestGeneration(people, rootId);
  const overall = computeOverall(people, idSet, ancestry, generations);
  return { firstNames, surnames, ancestry, military, overall };
}

/**
 * Insight bundles for the Insights page: one per side, plus Combined when there are two.
 * `sides` comes from site.config.json: [{ key, name, root }, ...].
 */
export function computeSideInsights(people, origins, sides, rules = NO_RULES) {
  const out = {};
  for (const s of sides) {
    const set = collectSide(people, s.root);
    out[s.key] = { ...computeInsights(people, origins, s.root, set, rules), label: s.name, rootId: s.root, personCount: set.size };
  }
  if (sides.length === 2) {
    const [a, b] = sides.map(s => out[s.key]);
    const ancestry = averageAncestry(a.ancestry, b.ancestry);
    out.combined = {
      firstNames: computeFirstNames(people),
      surnames: computeSurnames(people, rules),
      ancestry,
      military: computeMilitary(people),
      overall: computeOverall(people, null, ancestry, Math.max(a.overall.generations, b.overall.generations)),
      label: 'Combined', rootId: null, personCount: people.size,
    };
  }
  return out;
}

/**
 * Direct-ancestor lifespan rows for the "Who was alive together" Insights chart.
 * Living people are omitted (privacy: no exact dates; they also lack death years).
 */
export function computeContemporaries(people, sides) {
  const sideSets = (sides || []).map(s => ({
    key: s.key,
    name: s.name,
    color: s.color,
    ids: collectAncestorsDirect(people, s.root),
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
      if (birth === 9999 && death === 9999) continue;
      const b = birth === 9999 ? null : birth;
      const d = death === 9999 ? null : death;
      if (b == null && d == null) continue;
      rows.push({
        id: p.id,
        name: p.name,
        side: sideOf(p.id),
        birth: b,
        death: d,
        // Open-ended bars when only one end is known (cap for chart scale).
        birthChart: b ?? (d != null ? d - 70 : null),
        deathChart: d ?? (b != null ? Math.min(b + 90, new Date().getFullYear()) : null),
      });
    }
  }

  rows.sort((a, b) => (a.birth ?? 9999) - (b.birth ?? 9999) || a.name.localeCompare(b.name, 'en'));
  const years = rows.flatMap(r => [r.birthChart, r.deathChart]).filter(y => y != null);
  const yearMin = years.length ? Math.min(...years) : 1650;
  const yearMax = years.length ? Math.max(...years) : new Date().getFullYear();
  return {
    people: rows,
    sides: sideSets.map(s => ({ key: s.key, name: s.name, color: s.color })),
    yearMin,
    yearMax,
  };
}

/** Direct ancestors only (root + parents recursively), including the root. */
function collectAncestorsDirect(people, rootId) {
  const set = new Set();
  function walk(id) {
    if (!id || !people.has(id) || set.has(id)) return;
    set.add(id);
    const p = people.get(id);
    walk(p.parents?.father);
    walk(p.parents?.mother);
  }
  if (people.has(rootId)) walk(rootId);
  return set;
}

const YEAR_TOKEN = /\b(1[0-9]{3}|20[0-9]{2})\b/g;
const YEAR_SPAN = /\b\d{3,4}\s*[–—\/-]\s*\d{2,4}\b/;

function yearsInDate(s) {
  return [...String(s ?? '').matchAll(YEAR_TOKEN)].map(m => +m[1]);
}

/**
 * Year for the age-at-death chart. Accepts '1957', '12 Mar 2011', 'abt 1750',
 * 'bef 1820'. Returns null when the date is missing, unparsed, or only a range
 * ('about 1826-28', '1797 or 1799', '1880 (or 1890)').
 */
export function parseLifespanYear(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/\b(?:between|bet\.?)\b/i.test(s)) return null;
  for (const inner of [...s.matchAll(/\(([^)]*)\)/g)].map(m => m[1])) {
    if (/\bor\b/i.test(inner) && yearsInDate(inner).length) return null;
  }
  const core = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!core) return null;
  if (YEAR_SPAN.test(core)) return null;
  const years = [...new Set(yearsInDate(core))];
  if (years.length !== 1) return null;
  return years[0];
}

function lifespanDateKind(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 'missing';
  if (parseLifespanYear(s) != null) return 'year';
  return 'range';
}

/**
 * Age at death for the Insights chart. Year difference, or completed years
 * when both dates are exact day-month-year values.
 */
export function chartAgeAtDeath(birthRaw, deathRaw) {
  const birthYear = parseLifespanYear(birthRaw);
  const deathYear = parseLifespanYear(deathRaw);
  if (birthYear == null || deathYear == null) return null;
  const b = parseVerifiableDate(birthRaw);
  const d = parseVerifiableDate(deathRaw);
  let age = deathYear - birthYear;
  if (b && d && b.month != null && b.day != null && d.month != null && d.day != null) {
    age = d.year - b.year;
    if (d.month < b.month || (d.month === b.month && d.day < b.day)) age--;
  }
  return { age, birthYear, deathYear };
}

function medianOf(values) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function meanOf(values) {
  if (!values.length) return null;
  return values.reduce((s, n) => s + n, 0) / values.length;
}

function bucketStart(year) {
  return year - (year % 25);
}

function summarizeBuckets(rows) {
  const map = new Map();
  for (const r of rows) {
    const start = bucketStart(r.birthYear);
    if (!map.has(start)) map.set(start, []);
    map.get(start).push(r);
  }
  const starts = [...map.keys()].sort((a, b) => a - b);
  return starts.map(start => {
    const group = map.get(start);
    const ages = group.map(r => r.age);
    return {
      start,
      end: start + 24,
      label: start + '\u2013' + (start + 24),
      n: group.length,
      average: meanOf(ages),
      median: medianOf(ages),
      sparse: group.length < 3,
      people: group,
    };
  });
}

function summarySentence(rows) {
  const s1700 = rows.filter(r => r.birthYear >= 1700 && r.birthYear <= 1799);
  const s1900 = rows.filter(r => r.birthYear >= 1900);
  const fmt = n => (Math.round(n * 10) / 10).toFixed(1);
  if (s1700.length && s1900.length) {
    return 'Ancestors born in the 1700s lived to an average of ' + fmt(meanOf(s1700.map(r => r.age)))
      + '; those born after 1900 to ' + fmt(meanOf(s1900.map(r => r.age))) + '.';
  }
  if (s1700.length) {
    return 'Ancestors born in the 1700s lived to an average of ' + fmt(meanOf(s1700.map(r => r.age))) + '.';
  }
  if (s1900.length) {
    return 'People born after 1900 lived to an average of ' + fmt(meanOf(s1900.map(r => r.age))) + '.';
  }
  if (rows.length) {
    return 'The ' + rows.length + ' people in this view lived to an average of ' + fmt(meanOf(rows.map(r => r.age))) + '.';
  }
  return 'No deceased people in this view have both a birth year and a death year.';
}

function viewStats(rows) {
  return {
    n: rows.length,
    buckets: summarizeBuckets(rows),
    summary: summarySentence(rows),
    people: rows,
  };
}

/**
 * Age at death by 25-year birth cohort. Living people are omitted.
 * Impossible ages (under 0 or over 110) are listed in `warnings`.
 */
export function computeAgeAtDeathOverTime(people, sides) {
  const sideSets = (sides || []).map(s => ({
    key: s.key,
    name: s.name,
    color: s.color,
    ids: collectSide(people, s.root),
  }));

  function sidesOf(id) {
    return sideSets.filter(s => s.ids.has(id)).map(s => s.key);
  }

  const excluded = {
    living: 0,
    missingBirth: 0,
    missingDeath: 0,
    missingBoth: 0,
    rangeBirth: 0,
    rangeDeath: 0,
    impossible: 0,
  };
  const warnings = [];
  const included = [];

  for (const p of people.values()) {
    if (p.living) { excluded.living++; continue; }
    const birthKind = lifespanDateKind(p.birth?.date);
    const deathKind = lifespanDateKind(p.death?.date);
    if (birthKind === 'missing' && deathKind === 'missing') { excluded.missingBoth++; continue; }
    if (birthKind === 'missing') { excluded.missingBirth++; continue; }
    if (deathKind === 'missing') { excluded.missingDeath++; continue; }
    if (birthKind === 'range') { excluded.rangeBirth++; continue; }
    if (deathKind === 'range') { excluded.rangeDeath++; continue; }

    const parsed = chartAgeAtDeath(p.birth?.date, p.death?.date);
    if (!parsed) {
      excluded.rangeBirth++;
      continue;
    }
    if (parsed.age < 0 || parsed.age > 110) {
      excluded.impossible++;
      warnings.push(
        p.id + ': impossible age at death ' + parsed.age
        + ' (born ' + p.birth.date + ', died ' + p.death.date + ')'
      );
      continue;
    }
    included.push({
      id: p.id,
      name: p.name,
      birthYear: parsed.birthYear,
      deathYear: parsed.deathYear,
      age: parsed.age,
      sides: sidesOf(p.id),
    });
  }

  included.sort((a, b) => a.birthYear - b.birthYear || a.name.localeCompare(b.name, 'en'));

  const survived = rows => rows.filter(r => r.age > 5);
  const onSide = (rows, key) => rows.filter(r => r.sides.includes(key));

  const views = {
    combined: {
      all: viewStats(included),
      survived: viewStats(survived(included)),
    },
  };
  for (const s of sideSets) {
    const rows = onSide(included, s.key);
    views[s.key] = {
      all: viewStats(rows),
      survived: viewStats(survived(rows)),
    };
  }

  return {
    people: included,
    sides: sideSets.map(s => ({ key: s.key, name: s.name, color: s.color })),
    views,
    excluded,
    included: included.length,
    warnings,
  };
}
