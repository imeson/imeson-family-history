#!/usr/bin/env node
// Build-time privacy guard. Living people: names, places and years only.
// Nobody (living or not) may carry contact details. See CONTRIBUTING.md.
//
// Also scans built HTML/JSON under dist/ (when --html is passed) and image
// assets for unstripped EXIF GPS / device-owner metadata (pure-JS header check).
//
// Usage: node scripts/check-privacy.mjs
//        node scripts/check-privacy.mjs --html dist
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
// Bare "St"/"Dr" without a period must not swallow place names like "St Johnston" or "Riviere Dr" after a year.
const STREET_ADDR = /\b\d{1,5}\s+[A-Za-z][A-Za-z'.-]+(?:\s+[A-Za-z][A-Za-z'.-]+){0,3}\s+(?:Street|St\.(?=\s|$|,)|Avenue|Ave\.(?=\s|$|,)|Boulevard|Blvd\.(?=\s|$|,)|Road|Rd\.(?=\s|$|,)|Drive|Dr\.(?=\s|$|,)|Lane|Ln\.(?=\s|$|,)|Court|Ct\.(?=\s|$|,)|Place|Pl\.(?=\s|$|,)|Way|Terrace|Ter\.(?=\s|$|,)|Circle|Cir\.(?=\s|$|,))\b/i;
const MODERN_UNIT = /\b(?:Apt\.?|Apartment|Suite|Ste\.?|Unit|#)\s*[A-Za-z]?\d[\w-]*\b/i;
const ROOM_CONTACT = /\bRoom\s+#?\s*\d{1,4}[A-Za-z]?\b/i;

/** Archive / farm / estate citation numbers that must never count as contact details. */
const ARCHIVE_OR_FARM = /\b(?:Wehdem|Oppendorf|Stemwede|Kulm|Tarutino|Friedenstal|Wittenberg|Lot|cert\.?|entry|film|DGS|image|page|pp?\.?|folio|ark|Group\s+Reg|household|house)\b|\bno\.?\s*\d+\b/i;
/** Modern mailing-address markers (not historical census / farm citations). */
const MODERN_MAILING = /\b(?:lives?\s+at|resides?\s+at|current\s+address|mailing\s+address|zip\s*code|postal\s*code|\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b)/i;

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
/** EXIF tags that identify a camera / owner without being GPS. */
const CAMERA_TAGS = new Set([
  0x010f, // Make
  0x0110, // Model
  0x013b, // Artist
  0x8298, // Copyright
  0x9c9d, // XPAuthor / OwnerName (Windows)
]);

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

function walkFiles(dir, pred, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(p, pred, out);
    else if (ent.isFile() && pred(ent.name, p)) out.push(p);
  }
  return out;
}

function checkBuiltText(file, text, errors) {
  const rel = path.relative(ROOT, file);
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

  // Street numbers: require modern mailing cues in the *same line/chunk*, not the whole file
  // (people.json otherwise trips on a historical "Ferry Road" next to an unrelated ZIP mention).
  for (const chunk of stripped.split(/[\n\r<>]+/)) {
    if (!STREET_ADDR.test(chunk)) continue;
    if (!MODERN_MAILING.test(chunk)) continue;
    const street = findMatch(STREET_ADDR, chunk);
    if (street) errors.push(rel + ': street address "' + street + '"');
  }
}

function checkBuiltOutput(dir, errors, people) {
  for (const file of walkFiles(dir, (name) => name.endsWith('.html') || name.endsWith('.json'))) {
    const text = fs.readFileSync(file, 'utf8');
    checkBuiltText(file, text, errors);
  }

  // Living-person leak in compiled people.json: each living record must be year-only
  // (deceased relatives' full dates on a living person's HTML page are expected).
  const peopleJson = path.join(dir, 'data', 'people.json');
  if (fs.existsSync(peopleJson)) {
    let rows;
    try { rows = JSON.parse(fs.readFileSync(peopleJson, 'utf8')); }
    catch (e) { errors.push(path.relative(ROOT, peopleJson) + ': invalid JSON (' + e.message + ')'); rows = null; }
    if (Array.isArray(rows)) {
      for (const p of rows) {
        if (!p?.living) continue;
        const blob = walkStrings(p).join('\n');
        const hit = findMatch(FULL_DATE, blob);
        if (hit) {
          errors.push(path.relative(ROOT, peopleJson) + ': living person "' + (p.id || p.name)
            + '" still has full date "' + hit + '" after the privacy scrub');
        }
      }
    }
  }
}

/**
 * Lightweight EXIF reader for JPEG / PNG / WebP.
 * Returns { gps: boolean, camera: boolean, detail?: string }.
 */
export function scanImageExif(buf) {
  if (!buf || buf.length < 12) return { gps: false, camera: false };
  if (buf[0] === 0xff && buf[1] === 0xd8) return scanJpegExif(buf);
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return scanPngExif(buf);
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return scanWebpExif(buf);
  }
  return { gps: false, camera: false };
}

function scanTiffExif(buf, tiffOffset) {
  if (tiffOffset + 8 > buf.length) return { gps: false, camera: false };
  const endian = buf.toString('ascii', tiffOffset, tiffOffset + 2);
  const le = endian === 'II';
  if (!le && endian !== 'MM') return { gps: false, camera: false };
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  let gps = false;
  let camera = false;
  let gpsDetail = '';

  function walkIfd(offset, isGps) {
    if (offset <= 0 || offset + 2 > buf.length) return;
    const n = u16(offset);
    if (n > 200) return;
    for (let e = 0; e < n; e++) {
      const off = offset + 2 + e * 12;
      if (off + 12 > buf.length) break;
      const tag = u16(off);
      const type = u16(off + 2);
      const count = u32(off + 4);
      const val = u32(off + 8);
      if (isGps) {
        // GPSLatitude (2) / GPSLongitude (4) with rational triples = real coords.
        if ((tag === 0x0002 || tag === 0x0004) && type === 5 && count >= 3) {
          gps = true;
          gpsDetail = tag === 0x0002 ? 'GPSLatitude' : 'GPSLongitude';
        }
      } else {
        if (CAMERA_TAGS.has(tag)) camera = true;
        if (tag === 0x8825) walkIfd(tiffOffset + val, true); // GPS IFD pointer
      }
    }
  }

  const ifd0 = tiffOffset + u32(tiffOffset + 4);
  walkIfd(ifd0, false);
  return { gps, camera, detail: gpsDetail || undefined };
}

function scanJpegExif(buf) {
  let i = 2;
  let result = { gps: false, camera: false };
  while (i + 4 < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) break;
    if (marker === 0xe1) {
      const start = i + 4;
      if (buf.toString('ascii', start, start + 4) === 'Exif') {
        const r = scanTiffExif(buf, start + 6);
        result = { gps: result.gps || r.gps, camera: result.camera || r.camera, detail: r.detail || result.detail };
      }
    }
    i += 2 + len;
  }
  return result;
}

function scanPngExif(buf) {
  // PNG eXIf chunk (or textual XML with GPS).
  let offset = 8;
  let result = { gps: false, camera: false };
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;
    if (type === 'eXIf') {
      const r = scanTiffExif(buf, dataStart);
      result = { gps: result.gps || r.gps, camera: result.camera || r.camera, detail: r.detail || result.detail };
    } else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const slice = buf.toString('latin1', dataStart, Math.min(dataEnd, dataStart + 512));
      if (/GPSLatitude|GPSLongitude|GPS Img Direction/i.test(slice)) {
        result = { gps: true, camera: result.camera, detail: 'PNG text GPS' };
      }
      if (/\b(?:Make|Model|Artist|OwnerName|Copyright)\b/i.test(slice)) result.camera = true;
    }
    offset = dataEnd + 4; // skip CRC
  }
  return result;
}

function scanWebpExif(buf) {
  // RIFF chunks after WEBP header.
  let offset = 12;
  let result = { gps: false, camera: false };
  while (offset + 8 <= buf.length) {
    const type = buf.toString('ascii', offset, offset + 4);
    const len = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd > buf.length) break;
    if (type === 'EXIF') {
      // May start with "Exif\0\0" or raw TIFF.
      let tiff = dataStart;
      if (buf.toString('ascii', dataStart, dataStart + 4) === 'Exif') tiff = dataStart + 6;
      const r = scanTiffExif(buf, tiff);
      result = { gps: result.gps || r.gps, camera: result.camera || r.camera, detail: r.detail || result.detail };
    }
    offset = dataEnd + (len % 2); // pad to even
  }
  return result;
}

function checkImages(dirs, errors, warnings) {
  let scanned = 0;
  for (const dir of dirs) {
    for (const file of walkFiles(dir, (name) => IMAGE_EXT.test(name))) {
      // Skip huge map tiles / generated assets if any; only photo-sized headers needed.
      const buf = fs.readFileSync(file);
      scanned++;
      const r = scanImageExif(buf);
      const rel = path.relative(ROOT, file);
      if (r.gps) {
        errors.push(rel + ': image EXIF contains GPS coordinates'
          + (r.detail ? ' (' + r.detail + ')' : '')
          + ' — strip location metadata before publishing');
      } else if (r.camera) {
        warnings.push(rel + ': image has camera/device EXIF (Make/Model/Artist) but no GPS; consider stripping for privacy');
      }
    }
  }
  return scanned;
}

/**
 * Remove JPEG APP1 Exif segments (used to clean scanned photos that still
 * carry phone GPS). Other segments and image data are left untouched.
 */
export function stripJpegExif(buf) {
  if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const out = [Buffer.from([0xff, 0xd8])];
  let i = 2;
  let stripped = false;
  while (i + 4 < buf.length) {
    if (buf[i] !== 0xff) {
      out.push(buf.subarray(i));
      break;
    }
    const marker = buf[i + 1];
    if (marker === 0xda) { // SOS — copy rest
      out.push(buf.subarray(i));
      break;
    }
    if (marker === 0xd9) { // EOI
      out.push(buf.subarray(i, i + 2));
      break;
    }
    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) {
      out.push(buf.subarray(i));
      break;
    }
    const isExif = marker === 0xe1 && buf.toString('ascii', i + 4, i + 8) === 'Exif';
    if (isExif) {
      stripped = true;
    } else {
      out.push(buf.subarray(i, i + 2 + len));
    }
    i += 2 + len;
  }
  return stripped ? Buffer.concat(out) : null;
}

function main() {
  const family = loadFamily(ROOT);
  const errors = [];
  const warnings = [];
  for (const p of family.people.values()) checkPerson(p, errors);
  if (HTML_DIR) checkBuiltOutput(HTML_DIR, errors, family.people);

  // Source scan: static/ + site/. Built scan: dist/ only (already copies static + theme assets).
  const imageDirs = HTML_DIR
    ? [HTML_DIR]
    : [path.join(ROOT, 'static'), path.join(ROOT, 'site')];
  const imageCount = checkImages(imageDirs, errors, warnings);

  for (const w of warnings) console.warn('privacy warning: ' + w);

  if (errors.length) {
    for (const e of errors) console.error('privacy: ' + e);
    console.error(errors.length + ' privacy error(s).');
    process.exit(1);
  }
  console.log('Privacy OK: ' + family.people.size + ' people'
    + (HTML_DIR ? ', HTML/JSON under ' + path.relative(ROOT, HTML_DIR) : '')
    + ', ' + imageCount + ' image' + (imageCount === 1 ? '' : 's') + ' scanned'
    + (warnings.length ? ' (' + warnings.length + ' warning' + (warnings.length === 1 ? '' : 's') + ')' : '')
    + '.');
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) main();
