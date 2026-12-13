// Insights page: first names, birth surnames, pedigree-by-nation, military.
// Parsing lives here so the people-index ?first= filter uses the same given-name rules.

import { FLAG_META } from './origin.mjs';

const TITLES = /^(?:Dr|Rev(?:\.?\s*Dr)?|Pastor|Mrs|Mr|Miss|Ms|Prof)\.?\s+/i;
const SUFFIX = /\s+(?:Jr\.?|Sr\.?|II|III|IV)\.?$/i;
const PATRONYMIC = /(?:sson|dotter)$/i;
const FARM_NAMES = new Set([
  'witik', 'havela', 'havila', 'räiha', 'raiha', 'nissilä', 'nissila',
]);
// Parentheticals that are given-name expansions / nicknames, not maiden or farm names.
const GIVEN_PARENS = new Set([
  'alphina', 'anders', 'andrew sr.', 'andrew sr', 'bertrum', 'blaise', 'carl', 'christian',
  'elizabeth', 'heinrich', 'joachim', 'margueritte', 'philip', 'susanna',
]);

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

function isGivenParens(inner) {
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
  return GIVEN_PARENS.has(t);
}

function isFarmName(inner) {
  const t = String(inner || '').trim().toLowerCase();
  return FARM_NAMES.has(t);
}

export function normalizeSurname(s) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (/^bellon[\s-]+sere$/i.test(t) || /^bellon[\s-]+serre$/i.test(t) || /^bellon-ser+e$/i.test(t)) {
    return 'Bellon-Serre';
  }
  return t;
}

function lastToken(s) {
  const parts = String(s || '').trim().split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] || '';
}

function surnameFromPlain(name) {
  let s = String(name || '').replace(/\s+/g, ' ').trim().replace(SUFFIX, '').trim();
  const parts = s.split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return null;
  if (/^child$/i.test(parts[parts.length - 1]) && parts.length >= 2) {
    return normalizeSurname(parts[parts.length - 2]);
  }
  const lastTwo = parts.slice(-2).join(' ');
  if (/^bellon[\s-]+sere$/i.test(lastTwo) || /^bellon[\s-]+serre$/i.test(lastTwo)) {
    return 'Bellon-Serre';
  }
  const sur = parts[parts.length - 1];
  if (isPatronymic(sur)) return null;
  if (parts.length >= 3 && isPatronymic(parts[parts.length - 2])) return normalizeSurname(sur);
  return normalizeSurname(sur);
}

/**
 * Birth surname for Insights. Returns a string, or null to omit (patronymic-only
 * with no farm name, unknown maiden, given-name-only).
 */
export function birthSurname(p) {
  let name = String(p?.name || '').replace(/"[^"]*"/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return null;

  const born = name.match(/\(born\s+([^)]+)\)/i);
  if (born) return normalizeSurname(born[1].trim());

  if (/\(maiden name unknown\)/i.test(name)) return null;
  if (/\(maiden name uncertain/i.test(name)) {
    name = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
    return surnameFromPlain(name);
  }

  name = name.replace(/\s*\((?:of |indexed )[^)]*\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(SUFFIX, '').trim();

  const m = name.match(/^(.*?)\s*\(([^)]+)\)\s*(.*)$/);
  if (m) {
    const before = m[1].trim();
    const inner = m[2].trim();
    const after = m[3].trim();
    if (isGivenParens(inner)) {
      return surnameFromPlain((before + ' ' + after).trim());
    }
    if (after) {
      // First (Maiden) Married — maiden is the birth surname.
      return normalizeSurname(inner);
    }
    if (isFarmName(inner) || isPatronymic(lastToken(before))) {
      const beforeParts = before.split(/\s+/).filter(Boolean);
      // "Matts Wilhelm Mattsson Nissilä (Havila)" — keep Nissilä, not the extra farm note.
      if (isFarmName(inner) && beforeParts.length >= 3 && !isPatronymic(lastToken(before))) {
        return surnameFromPlain(before);
      }
      return normalizeSurname(inner);
    }
    return surnameFromPlain(before);
  }
  return surnameFromPlain(name);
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

export function computeSurnames(people) {
  const map = new Map();
  let skippedPatronymic = 0;
  for (const p of people.values()) {
    const sur = birthSurname(p);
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

export function computeInsights(people, origins, rootId) {
  const firstNames = computeFirstNames(people);
  const surnames = computeSurnames(people);
  const ancestry = computeAncestry(people, origins, rootId);
  const military = computeMilitary(people);
  return { firstNames, surnames, ancestry, military };
}
