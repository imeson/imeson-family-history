#!/usr/bin/env node
// Build-time privacy guard. Living people: names, places and years only.
// Nobody (living or not) may carry contact details. See CONTRIBUTING.md.
//
// Usage: node scripts/check-privacy.mjs
//        node scripts/check-privacy.mjs --html dist   (also scan built HTML)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFamily } from './load.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlIdx = process.argv.indexOf('--html');
const HTML_DIR = htmlIdx >= 0 ? path.resolve(process.argv[htmlIdx + 1] || path.join(ROOT, 'dist')) : null;

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const FULL_DATE = new RegExp(
  String.raw`\b\d{1,2}(?:st|nd|rd|th)?\s+${MONTH}\.?,?\s+\d{4}\b` + '|'
  + String.raw`\b${MONTH}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b`,
  'i'
);
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
// US / NANP phones with real separators (dash/dot/parens). Spaces alone are too
// ambiguous (SVG path coords like "Q1204 239 1212" must not match).
const PHONE = /(?:\+?\d{1,3}[-.])?\(?\d{3}\)?[-.]\d{3}[-.]\d{4}\b|\(\d{3}\)\s*\d{3}[-.\s]?\d{4}\b/;
const STREET_ADDR = /\b\d{1,5}\s+[A-Za-z][A-Za-z'.-]+(?:\s+[A-Za-z][A-Za-z'.-]+){0,3}\s+(?:Street|St\.?|Avenue|Ave\.?|Boulevard|Blvd\.?|Road|Rd\.?|Drive|Dr\.?|Lane|Ln\.?|Court|Ct\.?|Place|Pl\.?|Way|Terrace|Ter\.?|Circle|Cir\.?)\b/i;
const MODERN_UNIT = /\b(?:Apt\.?|Apartment|Suite|Ste\.?|Unit|#)\s*[A-Za-z]?\d[\w-]*\b/i;
const ROOM_CONTACT = /\bRoom\s+#?\s*\d{1,4}[A-Za-z]?\b/i;

/** Archive / farm / estate citation numbers that must never count as contact details. */
const ARCHIVE_OR_FARM = /\b(?:Wehdem|Oppendorf|Stemwede|Kulm|Tarutino|Friedenstal|Wittenberg|Lot|cert\.?|entry|film|DGS|image|page|pp?\.?|folio|ark|Group\s+Reg|household|house)\b|\bno\.?\s*\d+\b/i;
/** Modern mailing-address markers (not historical census / farm citations). */
const MODERN_MAILING = /\b(?:lives?\s+at|resides?\s+at|current\s+address|mailing\s+address|zip\s*code|postal\s*code|\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b)/i;

function walkStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) walkStrings(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'id' || k === 'person' || k === 'father' || k === 'mother' || k === 'sources' || k === 'file' || k === 'url') continue;
      walkStrings(v, out);
    }
  }
  return out;
}

function structuredBirthDate(p) {
  return p?.birth?.date != null ? String(p.birth.date) : '';
}

function freeTextFields(p) {
  const parts = [];
  if (p.notes) parts.push(String(p.notes));
  for (const f of p.facts || []) {
    if (f.type) parts.push(String(f.type));
    if (f.text) parts.push(String(f.text));
  }
  for (const c of p.conflicts || []) parts.push(typeof c === 'string' ? c : JSON.stringify(c));
  for (const q of p.open_questions || []) parts.push(typeof q === 'string' ? q : JSON.stringify(q));
  for (const s of p.spouses || []) {
    if (s.note) parts.push(String(s.note));
    if (s.marriage?.date) parts.push(String(s.marriage.date));
    if (s.marriage?.place) parts.push(String(s.marriage.place));
  }
  for (const k of ['birth', 'death', 'burial']) {
    if (p[k]?.date) parts.push(String(p[k].date));
    if (p[k]?.place) parts.push(String(p[k].place));
  }
  return parts;
}

function findMatch(re, text) {
  const m = text.match(re);
  return m ? m[0] : null;
}

function checkPerson(p, errors) {
  const where = p.id;
  const allText = walkStrings(p).join('\n');
  const free = freeTextFields(p).join('\n');
  const birth = structuredBirthDate(p);

  const emailHit = findMatch(EMAIL, allText);
  if (emailHit) errors.push(where + ': email address "' + emailHit + '" is not allowed');

  const phoneHit = findMatch(PHONE, allText);
  if (phoneHit) errors.push(where + ': phone number "' + phoneHit + '" is not allowed');

  if (p.living) {
    if (FULL_DATE.test(birth) || FULL_DATE.test(free) || FULL_DATE.test(allText)) {
      const hit = findMatch(FULL_DATE, birth) || findMatch(FULL_DATE, free) || findMatch(FULL_DATE, allText);
      errors.push(where + ': living person has an exact day/month date ("' + hit + '"); use the year only');
    }
    const street = findMatch(STREET_ADDR, allText);
    if (street) errors.push(where + ': living person has a street address ("' + street + '")');
    const unit = findMatch(MODERN_UNIT, allText) || findMatch(ROOM_CONTACT, allText);
    if (unit) errors.push(where + ': living person has a unit/room number ("' + unit + '")');
    return;
  }

  // Deceased: no contact details. Historical census streets ("98 Ferry Road"),
  // Irish "house 7", German farm numbers ("Wehdem no. 132"), Lot/cert/entry/film/DGS
  // numbers and archive URLs are allowed — only modern mailing / unit contact forms fail.
  for (const chunk of walkStrings(p)) {
    if (MODERN_MAILING.test(chunk) && STREET_ADDR.test(chunk)) {
      const street = findMatch(STREET_ADDR, chunk);
      errors.push(where + ': modern street address "' + street + '" is not allowed');
    }
    const unit = findMatch(MODERN_UNIT, chunk);
    if (unit && !ARCHIVE_OR_FARM.test(chunk)) {
      errors.push(where + ': unit/apartment number "' + unit + '" is not allowed');
    }
    const room = findMatch(ROOM_CONTACT, chunk);
    if (room && !ARCHIVE_OR_FARM.test(chunk) && !/\bcensus\b|\bNAI\b|\bhousehold\b/i.test(chunk)) {
      errors.push(where + ': room number "' + room + '" is not allowed');
    }
  }
}

function walkHtmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkHtmlFiles(p, out);
    else if (ent.isFile() && ent.name.endsWith('.html')) out.push(p);
  }
  return out;
}

function checkHtml(dir, errors) {
  for (const file of walkHtmlFiles(dir)) {
    const rel = path.relative(ROOT, file);
    const text = fs.readFileSync(file, 'utf8');
    // Skip script/json blobs for email false positives on minified assets; still scan visible HTML.
    const stripped = text
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');
    const emailHit = findMatch(EMAIL, stripped);
    if (emailHit && !/example\.com|w3\.org|schema\.org/i.test(emailHit)) {
      errors.push(rel + ': email address "' + emailHit + '"');
    }
    const phoneHit = findMatch(PHONE, stripped);
    if (phoneHit) errors.push(rel + ': phone number "' + phoneHit + '"');
  }
}

const family = loadFamily(ROOT);
const errors = [];
for (const p of family.people.values()) checkPerson(p, errors);
if (HTML_DIR) checkHtml(HTML_DIR, errors);

if (errors.length) {
  for (const e of errors) console.error('privacy: ' + e);
  console.error(errors.length + ' privacy error(s).');
  process.exit(1);
}
console.log('Privacy OK: ' + family.people.size + ' people'
  + (HTML_DIR ? ', HTML under ' + path.relative(ROOT, HTML_DIR) : '') + '.');
