// Interactive primary-document scans: validation helpers and HTML for the viewer.
import { esc } from './html.mjs';

const VERIFY = new Set(['verified', 'draft']);

export function validateDocuments(docs, { people, sources, hasFile, errors }) {
  const seen = new Set();
  for (let i = 0; i < docs.length; i++) {
    const d = docs[i] || {};
    const where = 'documents.yaml documents[' + i + ']' + (d.id ? ' (' + d.id + ')' : '');
    if (!d.id || typeof d.id !== 'string') { errors.push(where + ': missing id'); continue; }
    if (seen.has(d.id)) errors.push(where + ': duplicate id "' + d.id + '"');
    else seen.add(d.id);
    if (!d.title) errors.push(where + ': missing title');
    if (!d.image) errors.push(where + ': missing image');
    else if (!hasFile(d.image)) errors.push(where + ': image not found static/' + d.image);
    if (d.source && !sources.has(d.source)) errors.push(where + ': unknown source id "' + d.source + '"');
    if (!Array.isArray(d.people) || !d.people.length) errors.push(where + ': people must list at least one person id');
    else for (const pid of d.people) {
      if (!people.has(pid)) errors.push(where + ': person id "' + pid + '" not found');
    }
    if (!Array.isArray(d.lines) || !d.lines.length) errors.push(where + ': needs at least one annotated line');
    else {
      const lineIds = new Set();
      for (let j = 0; j < d.lines.length; j++) {
        const line = d.lines[j] || {};
        const lw = where + ' lines[' + j + ']';
        if (!line.id) errors.push(lw + ': missing id');
        else if (lineIds.has(line.id)) errors.push(lw + ': duplicate line id "' + line.id + '"');
        else lineIds.add(line.id);
        if (!line.original) errors.push(lw + ': missing original transcription');
        if (!line.translation) errors.push(lw + ': missing translation');
        if (!VERIFY.has(line.verification)) errors.push(lw + ': verification must be verified or draft');
        const b = line.box || {};
        for (const k of ['x', 'y', 'w', 'h']) {
          if (typeof b[k] !== 'number' || b[k] < 0 || b[k] > 1) errors.push(lw + ': box.' + k + ' must be a number from 0 to 1');
        }
        if (typeof b.x === 'number' && typeof b.w === 'number' && b.x + b.w > 1.001) errors.push(lw + ': box x+w exceeds 1');
        if (typeof b.y === 'number' && typeof b.h === 'number' && b.y + b.h > 1.001) errors.push(lw + ': box y+h exceeds 1');
      }
    }
  }
}

export function documentsForPerson(docs, personId) {
  return docs.filter(d => (d.people || []).includes(personId));
}

export function indexByPerson(docs) {
  const map = new Map();
  for (const d of docs) {
    for (const pid of d.people || []) {
      if (!map.has(pid)) map.set(pid, []);
      map.get(pid).push(d);
    }
  }
  return map;
}

const verifyLabel = v => v === 'verified' ? 'Visually Verified' : 'AI Draft';

/** Static shell for a document page; interactivity is in /assets/documents.js. */
export function documentViewerHtml(doc, { people, sources, linkPerson }) {
  const src = doc.source ? sources.get(doc.source) : null;
  const peopleLinks = (doc.people || []).map(id => {
    const p = people.get(id);
    return p ? '<a class="doc-person-chip" href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>' : '';
  }).filter(Boolean).join('');

  const linesJson = JSON.stringify(doc.lines.map(l => ({
    id: l.id,
    box: l.box,
    original: l.original,
    translation: l.translation,
    verification: l.verification,
  }))).replace(/</g, '\\u003c');

  let h = '<main class="document-page" data-doc-id="' + esc(doc.id) + '">';
  h += '<div class="doc-head no-print-hide">';
  h += '<p class="crumbs"><a href="/documents/">Documents</a></p>';
  h += '<h1>' + esc(doc.title) + '</h1>';
  if (doc.subtitle) h += '<p class="sub">' + esc(doc.subtitle) + '</p>';
  if (doc.summary) h += '<p class="lede">' + esc(doc.summary) + '</p>';
  h += '<p class="doc-meta muted">';
  const bits = [];
  if (doc.place) bits.push(esc(doc.place));
  if (doc.film) bits.push('Film ' + esc(doc.film));
  if (doc.page) bits.push('p. ' + esc(doc.page));
  if (doc.image_ref) bits.push(esc(doc.image_ref));
  h += bits.join(' · ');
  h += '</p>';
  if (doc.catalog_url) h += '<p class="doc-catalog"><a href="' + esc(doc.catalog_url) + '" rel="noopener">FamilySearch catalog</a>'
    + (src ? ' · <a href="' + esc(src.url) + '" rel="noopener">Source record</a>' : '') + '</p>';
  h += '<div class="doc-people"><span class="muted">Named in this entry:</span> ' + peopleLinks + '</div>';
  h += '</div>';

  h += '<div class="doc-viewer" id="doc-viewer">';
  h += '<div class="doc-toolbar no-print">';
  h += '<label class="doc-search-label">Find on the page <input type="search" id="doc-search" placeholder="Search transcription…" autocomplete="off"></label>';
  h += '<button type="button" class="doc-btn" id="doc-copy-line" disabled>Copy link to this line</button>';
  h += '<span class="doc-search-status muted" id="doc-search-status" aria-live="polite"></span>';
  h += '</div>';
  h += '<div class="doc-stage">';
  h += '<div class="doc-scan-wrap" id="doc-scan-wrap">';
  h += '<img class="doc-scan" id="doc-scan" src="/' + esc(doc.image) + '" alt="Scan: ' + esc(doc.title) + '" width="1400">';
  h += '<div class="doc-boxes" id="doc-boxes" aria-hidden="false"></div>';
  h += '</div>';
  h += '<aside class="doc-panel" id="doc-panel" aria-live="polite">';
  h += '<p class="muted doc-panel-hint">Hover or tap a highlighted line on the scan to read the transcription and translation.</p>';
  h += '<div id="doc-panel-body" hidden></div>';
  h += '</aside>';
  h += '</div>';
  h += '<ol class="doc-line-list" id="doc-line-list">';
  for (const line of doc.lines) {
    h += '<li id="line-' + esc(line.id) + '" data-line="' + esc(line.id) + '">';
    h += '<button type="button" class="doc-line-jump" data-line="' + esc(line.id) + '">';
    h += '<span class="doc-line-original">' + esc(line.original) + '</span>';
    h += '<span class="doc-line-trans">' + esc(line.translation) + '</span>';
    h += '<span class="doc-verify doc-verify-' + esc(line.verification) + '">' + esc(verifyLabel(line.verification)) + '</span>';
    h += '</button></li>';
  }
  h += '</ol>';
  h += '</div>';
  h += '<script id="doc-data" type="application/json">' + linesJson + '</script>';
  h += '<script src="/assets/documents.js"><\/script>';
  h += '</main>';
  return h;
}

// A person link in the page text: [[person-id]] or [[person-id|words to show]]
const NOTE_LINK = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/gi;

export function validateDocumentsText(text, { people, errors }) {
  for (const m of String(text.note || '').matchAll(NOTE_LINK)) {
    if (!people.has(m[1])) errors.push('documents.yaml page: person id "' + m[1] + '" not found');
  }
}

export function documentsIndexHtml(docs, { people, text = {} }) {
  let h = '<main class="documents-index">';
  h += '<h1>Primary documents</h1>';
  h += '<p class="lede">' + esc(text.intro || 'Tap or hover the handwriting on these scans to read a typed transcription and plain-English translation. Each line is marked Visually Verified or AI Draft.') + '</p>';
  h += '<div class="doc-cards">';
  for (const d of docs) {
    h += '<article class="doc-card">';
    h += '<a class="doc-card-img" href="/documents/' + esc(d.id) + '/"><img loading="lazy" src="/' + esc(d.image) + '" alt=""></a>';
    h += '<div class="doc-card-body">';
    h += '<h2><a href="/documents/' + esc(d.id) + '/">' + esc(d.title) + '</a></h2>';
    if (d.subtitle) h += '<p class="sub">' + esc(d.subtitle) + '</p>';
    if (d.summary) h += '<p>' + esc(d.summary) + '</p>';
    const names = (d.people || []).map(id => people.get(id)?.name).filter(Boolean);
    if (names.length) h += '<p class="muted small">Featuring: ' + names.map(esc).join('; ') + '</p>';
    h += '<p><a class="btn" href="/documents/' + esc(d.id) + '/">Open interactive scan</a></p>';
    h += '</div></article>';
  }
  h += '</div>';
  if (text.note) {
    h += '<section class="doc-also">';
    h += '<h2>' + esc(text.note_heading || 'Other records') + '</h2>';
    h += '<p class="lede">' + esc(text.note).replace(NOTE_LINK, (_, id, label) => '<a href="/people/' + id + '/">' + (label || esc(people.get(id).name)) + '</a>') + '</p>';
    h += '</section>';
  }
  h += '</main>';
  return h;
}
