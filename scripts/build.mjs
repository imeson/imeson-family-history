#!/usr/bin/env node
// Build the static family-history site from data/ into dist/.
// Usage: node scripts/build.mjs          (build)
//        node scripts/build.mjs --check  (validate data only)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { computeOrigins, FLAG_META, flagImgHtml } from './origin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const CHECK_ONLY = process.argv.includes('--check');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));

// ---------- load ----------
const errors = [], warnings = [];
const peopleDir = path.join(ROOT, 'data', 'people');
const people = new Map();
for (const f of fs.readdirSync(peopleDir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml')).sort()) {
  let p;
  try { p = YAML.parse(fs.readFileSync(path.join(peopleDir, f), 'utf8')); }
  catch (e) { errors.push(f + ': YAML error: ' + e.message); continue; }
  if (!p || !p.id) { errors.push(f + ': missing id'); continue; }
  if (p.id + '.yaml' !== f && p.id + '.yml' !== f) warnings.push(f + ': file name does not match id "' + p.id + '"');
  if (people.has(p.id)) errors.push(f + ': duplicate id ' + p.id);
  people.set(p.id, p);
}
const srcDoc = YAML.parse(fs.readFileSync(path.join(ROOT, 'data', 'sources.yaml'), 'utf8')) || {};
const sources = new Map();
for (const s of srcDoc.sources || []) { if (sources.has(s.id)) errors.push('sources.yaml: duplicate id ' + s.id); sources.set(s.id, s); }

// ---------- validate ----------
const CONF = new Set(['C', 'P', 'U']);
const checkConf = (where, c) => { if (c !== undefined && !CONF.has(c)) errors.push(where + ': confidence must be C, P or U (got ' + c + ')'); };
const checkSrc = (where, list) => { for (const s of list || []) if (!sources.has(s)) errors.push(where + ': unknown source id "' + s + '" (add it to data/sources.yaml)'); };
for (const p of people.values()) {
  const w = p.id;
  if (!p.name) errors.push(w + ': missing name');
  checkConf(w, p.confidence);
  for (const k of ['birth', 'death', 'burial']) if (p[k]) { checkConf(w + '.' + k, p[k].confidence); checkSrc(w + '.' + k, p[k].sources); }
  if (p.parents) { for (const r of ['father', 'mother']) if (p.parents[r] && !people.has(p.parents[r])) errors.push(w + ': parent "' + p.parents[r] + '" not found'); checkConf(w + '.parents', p.parents.confidence); }
  for (const s of p.spouses || []) { if (s.person && !people.has(s.person)) errors.push(w + ': spouse "' + s.person + '" not found'); if (s.marriage) { checkConf(w + '.marriage', s.marriage.confidence); checkSrc(w + '.marriage', s.marriage.sources); } }
  for (const f of p.facts || []) { checkConf(w + '.facts', f.confidence); checkSrc(w + '.facts', f.sources); }
  checkSrc(w, p.sources);
  for (const im of p.images || []) { if (!fs.existsSync(path.join(ROOT, 'static', im.file))) errors.push(w + ': image not found static/' + im.file); if (im.source) checkSrc(w + '.images', [im.source]); }
  for (const a of p.audio || []) { if (a.source) checkSrc(w + '.audio', [a.source]); if (!a.url) errors.push(w + ': audio entry missing url'); }
  if (p.origin && p.origin !== 'none' && typeof p.origin === 'object') {
    if (p.origin.flag && p.origin.flag !== 'none' && !FLAG_META[p.origin.flag]) errors.push(w + ': origin.flag "' + p.origin.flag + '" is not a known flag');
    checkConf(w + '.origin', p.origin.confidence);
  }
  if (p.living && JSON.stringify(p).match(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/)) warnings.push(w + ': living person has a full date in the file; the site shows only the year');
}
if (!people.has(config.rootPerson)) errors.push('site.config.json: rootPerson "' + config.rootPerson + '" not found');
for (const w of warnings) console.warn('warning: ' + w);
if (errors.length) { for (const e of errors) console.error('error: ' + e); console.error(errors.length + ' error(s).'); process.exit(1); }
console.log('Data OK: ' + people.size + ' people, ' + sources.size + ' sources.');
if (CHECK_ONLY) process.exit(0);

// ---------- origin flags (before living scrub; living people are later suppressed) ----------
const origins = computeOrigins(people);
{
  const counts = {};
  let shown = 0;
  for (const o of origins.values()) {
    if (!o?.show) continue;
    shown++;
    counts[o.flag] = (counts[o.flag] || 0) + 1;
  }
  console.log('Origin flags shown: ' + shown + ' (' + Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + n).join(', ') + ').');
}

// ---------- privacy ----------
// Living people: names, places and years only. Full dates are cut to the year everywhere they appear.
const MONTHS = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?';
const toYearText = s => typeof s !== 'string' ? s : s
  .replace(new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)? ' + MONTHS + ',? (\\d{4})\\b', 'g'), '$1')
  .replace(new RegExp('\\b' + MONTHS + ' \\d{1,2}(?:st|nd|rd|th)?,? (\\d{4})\\b', 'g'), '$1')
  .replace(new RegExp('\\b' + MONTHS + ' (\\d{4})\\b', 'g'), '$1')
  .replace(/\b\d{1,2}[\/.]\d{1,2}[\/.](\d{4})\b/g, '$1');
const scrub = o => { if (typeof o === 'string') return toYearText(o); if (Array.isArray(o)) return o.map(scrub); if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = (k === 'id' || k === 'person' || k === 'father' || k === 'mother' || k === 'sources' || k === 'file') ? v : scrub(v); return r; } return o; };
for (const [id, p] of people) if (p.living) people.set(id, scrub(p));
const isLiving = id => !!people.get(id)?.living;

// ---------- relationships ----------
const children = new Map(), spouses = new Map();
const addSp = (a, b, m) => { if (!spouses.has(a)) spouses.set(a, new Map()); const cur = spouses.get(a).get(b); if (!cur || (!cur.marriage && m)) spouses.get(a).set(b, { person: b, marriage: m }); };
for (const p of people.values()) {
  for (const r of ['father', 'mother']) { const par = p.parents?.[r]; if (par) { if (!children.has(par)) children.set(par, []); children.get(par).push(p.id); } }
  for (const s of p.spouses || []) if (s.person) { addSp(p.id, s.person, s.marriage); addSp(s.person, p.id, s.marriage); }
  const f = p.parents?.father, m = p.parents?.mother;
  if (f && m) { addSp(f, m, null); addSp(m, f, null); }
}
// a marriage involving a living person: show year only
for (const [a, mp] of spouses) for (const [b, rec] of mp) if (rec.marriage && (isLiving(a) || isLiving(b))) rec.marriage = scrub(rec.marriage);
const yearOf = d => { const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/); return m ? +m[1] : null; };
const byBirth = (a, b) => (yearOf(people.get(a).birth?.date) ?? 9999) - (yearOf(people.get(b).birth?.date) ?? 9999);
for (const l of children.values()) l.sort(byBirth);
const siblingsOf = id => {
  const p = people.get(id); const f = p.parents?.father, m = p.parents?.mother; const set = new Map();
  for (const par of [f, m]) if (par) for (const c of children.get(par) || []) if (c !== id) {
    const cp = people.get(c); const full = f && m && cp.parents?.father === f && cp.parents?.mother === m;
    set.set(c, full ? 'full' : 'half');
  }
  return [...set.entries()].sort((a, b) => byBirth(a[0], b[0]));
};
const lifespan = p => { const b = yearOf(p.birth?.date), d = yearOf(p.death?.date); if (p.living) return b ? 'b. ' + b : 'Living'; if (!b && !d) return ''; return (b ?? '?') + '\u2013' + (d ?? (p.death ? '?' : '')); };

// ---------- generations and branches (one call per tree) ----------
function buildTree(ROOTID, branches) {
const gen = new Map([[ROOTID, 0]]), anc = [ROOTID];
const branch = new Map();
for (let i = 0; i < anc.length; i++) {
  const id = anc[i], p = people.get(id);
  for (const r of ['father', 'mother']) { const par = p.parents?.[r]; if (par && !gen.has(par)) { gen.set(par, gen.get(id) + 1); anc.push(par); } }
}
for (const b of branches) {
  const stack = [b.person];
  while (stack.length) { const id = stack.pop(); if (!gen.has(id) || branch.has(id)) continue; branch.set(id, b.key); const p = people.get(id); for (const r of ['father', 'mother']) if (p.parents?.[r]) stack.push(p.parents[r]); }
}
const relName = (g, sex) => {
  const m = sex === 'M', f = sex === 'F';
  const base = g === 1 ? (m ? 'father' : f ? 'mother' : 'parent') : (m ? 'grandfather' : f ? 'grandmother' : 'grandparent');
  if (g <= 2) return base; if (g === 3) return 'great-' + base;
  const n = g - 2; const ord = n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  return ord + ' great-' + base;
};
const rootFirst = people.get(ROOTID).name.split(' ')[0];

// ---------- tree layout (ancestors up, siblings beside) ----------
const W = 190, H = 84, GAP = 14, FAMGAP = 30, ROWH = 150, FANG = 3, FANLIFT = 450;
function layout(withSiblings, rowh) {
  function block(id, side) {
    const nodes = [], links = [];
    const g = gen.get(id), p = people.get(id);
    const f = p.parents?.father, m = p.parents?.mother;
    let x = 0;
    const parents = [f, m].filter(Boolean);
    if (parents.length) {
      const bs = parents.map((pid, i) => block(pid, parents.length === 2 ? (i === 0 ? 'L' : 'R') : side));
      let merged = bs[0];
      if (bs[1]) merged = pack(bs[0], bs[1], FAMGAP);
      nodes.push(...merged.nodes); links.push(...merged.links);
      const px = parents.map(pid => merged.nodes.find(n => n.id === pid).x);
      x = px.reduce((a, b) => a + b, 0) / px.length;
      links.push({ kind: 'parent', from: parents, to: id });
      if (parents.length === 2) links.push({ kind: 'couple', a: parents[0], b: parents[1] });
    }
    nodes.push({ id, x, g, kind: id === ROOTID ? 'root' : 'ancestor' });
    if (withSiblings) {
      const sibs = siblingsOf(id);
      const dir = side === 'L' ? -1 : 1;
      let cx = x;
      for (const [sid, kind] of (dir < 0 ? sibs.slice().reverse() : sibs)) {
        cx += dir * (W + GAP);
        nodes.push({ id: sid, x: cx, g, kind: 'sibling', half: kind === 'half', of: id });
      }
      if (sibs.length) links.push({ kind: 'sibgroup', from: parents, members: [id, ...sibs.map(s => s[0])], to: id });
    }
    return mk(nodes, links);
  }
  function mk(nodes, links) { const c = new Map(); for (const n of nodes) { const e = c.get(n.g) || [Infinity, -Infinity]; e[0] = Math.min(e[0], n.x - W / 2); e[1] = Math.max(e[1], n.x + W / 2); c.set(n.g, e); } return { nodes, links, c }; }
  function pack(a, b, gap) {
    let shift = -Infinity;
    for (const [g, eb] of b.c) { const ea = a.c.get(g); if (ea) shift = Math.max(shift, ea[1] - eb[0] + gap); }
    if (shift === -Infinity) shift = 0;
    const nb = b.nodes.map(n => ({ ...n, x: n.x + shift }));
    return mk([...a.nodes, ...nb], [...a.links, ...b.links]);
  }
  const root = block(ROOTID, 'R');
  if (!withSiblings) {
    // Keep the first generations close together (a neat pedigree near the start person);
    // older generations keep their packed positions and fan out above with curved lines.
    const rx = root.nodes.find(n => n.id === ROOTID).x, byId = new Map(root.nodes.map(n => [n.id, n]));
    const place = (id, g, i) => {
      const n = byId.get(id); if (!n || g > FANG) return;
      if (g > 0) n.x = rx + (i - (2 ** g - 1) / 2) * (W + GAP) * 2 ** (FANG - g);
      const p = people.get(id).parents || {};
      if (p.father) place(p.father, g + 1, 2 * i); if (p.mother) place(p.mother, g + 1, 2 * i + 1);
    };
    place(ROOTID, 0, 0);
    for (const l of root.links) if (l.kind === 'parent' && gen.get(l.to) === FANG) l.curve = true;
  }
  // root's spouse(s) to the left of the root
  const nodes = root.nodes; const rx = nodes.find(n => n.id === ROOTID).x; let sx = rx;
  const links = root.links;
  for (const sid of spouses.get(ROOTID)?.keys() || []) if (!nodes.some(n => n.id === sid)) { sx -= W + GAP; nodes.push({ id: sid, x: sx, g: 0, kind: 'spouse' }); links.push({ kind: 'couple', a: sid, b: ROOTID }); }
  const minX = Math.min(...nodes.map(n => n.x)) - W / 2;
  for (const n of nodes) { n.x = Math.round(n.x - minX); n.y = -n.g * rowh - (!withSiblings && n.g > FANG ? FANLIFT : 0); }
  // one big label per family line, shown when zoomed out
  const regions = [];
  for (const br of branches) {
    let ns = nodes.filter(n => branch.get(n.kind === 'sibling' ? n.of : n.id) === br.key && n.g > FANG);
    if (!ns.length) ns = nodes.filter(n => branch.get(n.id) === br.key && n.g === FANG);
    if (!ns.length) continue;
    regions.push({ key: br.key, x0: Math.min(...ns.map(n => n.x)) - W / 2, x1: Math.max(...ns.map(n => n.x)) + W / 2, y0: Math.min(...ns.map(n => n.y)) });
  }
  return { nodes, links, regions, rowh };
}
const cardData = id => {
  const p = people.get(id);
  const o = origins.get(id);
  const d = { n: p.name, l: lifespan(p), c: p.confidence || 'U', s: p.sex || 'U', v: p.living ? 1 : 0, b: branch.get(id) || null };
  if (o?.show && o.flag) { d.f = o.flag; d.ft = o.title; d.fc = o.confidence; }
  const imgs = p.images || [];
  const thumb = imgs.find(im => im.portrait) || imgs.find(im => im.file && String(im.file).startsWith('photos/')) || null;
  if (thumb?.file) d.ph = thumb.file;
  return d;
};
const layouts = { full: layout(true, ROWH), compact: layout(false, 200) };
const onTree = new Set(layouts.full.nodes.map(n => n.id));
const treeData = {
  root: ROOTID, W, H, ROWH,
  maxGen: Math.max(...gen.values()),
  branches,
  people: Object.fromEntries([...people.keys()].map(id => [id, { ...cardData(id), a: (people.get(id).also_known_as || []).join(' | '), t: onTree.has(id) ? 1 : 0 }])),
  layouts,
};
return { ROOTID, gen, branch, branches, relName, rootFirst, layouts, onTree, treeData };
}
const MAIN = buildTree(config.rootPerson, config.branches || []);
const { ROOTID, gen, branch, branches, relName, rootFirst, layouts, onTree, treeData } = MAIN;
// Extra trees (for example a spouse's ancestors) get their own page and are linked from the root person's card.
const EXTRA = (config.trees || []).map(t => { if (!people.has(t.root)) { console.error('error: site.config.json trees: root "' + t.root + '" not found'); process.exit(1); } return { ...t, T: buildTree(t.root, t.branches || []) }; });
for (const t of EXTRA) {
  if (treeData.people[t.root]) { treeData.people[t.root].tr = t.path; treeData.people[t.root].tl = 'Open ' + (t.navLabel || t.label); }
  const back = t.T.treeData.people[ROOTID]; if (back) { back.tr = '/'; back.tl = 'Open ' + (config.treeLabel || rootFirst + "'s tree"); }
}

// ---------- html helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CONFTXT = { C: 'Confirmed', P: 'Probable', U: 'Unverified' };
const badge = c => c ? '<span class="conf conf-' + esc(c) + '" title="' + esc(CONFTXT[c]) + '">' + esc(c) + '</span>' : '';
const plink = id => { const p = people.get(id); return '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>' + (lifespan(p) ? ' <span class="muted">(' + esc(lifespan(p)) + ')</span>' : ''); };
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" rel="noopener">$1</a>');
function page({ title, body, desc = '', extraHead = '' }) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
    + '<title>' + esc(title) + '</title><meta name="description" content="' + esc(desc) + '"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/style.css">' + (config.allowIndexing ? '' : '<meta name="robots" content="noindex">') + extraHead + '</head><body>'
    + '<header class="top"><a class="brand" href="/">' + esc(config.title) + '</a><nav><a href="/">Tree</a>' + EXTRA.map(t => '<a href="' + esc(t.path) + '">' + esc(t.navLabel || t.label) + '</a>').join('') + '<a href="/people/">People</a><a href="/sources/">Sources</a><a href="/about/">About</a></nav></header>'
    + body + '<footer class="foot">Built from the research data in this site\'s repository. Confidence: <b>C</b> confirmed, <b>P</b> probable, <b>U</b> unverified. <a href="/family.ged">Download GEDCOM</a></footer></body></html>';
}
const srcList = new Map(); // per page numbering
function cite(list) { if (!list?.length) return ''; return '<span class="cites">' + list.map(s => { const src = sources.get(s); if (!srcList.has(s)) srcList.set(s, srcList.size + 1); return '<a href="' + esc(src.url) + '" rel="noopener" title="' + esc(src.title) + '">[' + srcList.get(s) + ']</a>'; }).join('') + '</span>'; }
function evRow(label, e) {
  if (!e) return '';
  return '<tr><th>' + label + '</th><td>' + esc(e.date || '') + (e.date && e.place ? ', ' : '') + esc(e.place || '') + ' ' + badge(e.confidence) + cite(e.sources) + '</td></tr>';
}

// ---------- person pages ----------
function personPage(id) {
  srcList.clear();
  const p = people.get(id); const g = gen.get(id);
  let rel = '';
  if (id === ROOTID) rel = 'Root of this tree';
  else if (g) rel = rootFirst + "'s " + relName(g, p.sex);
  else { const sibOf = layouts.full.nodes.find(n => n.id === id && n.kind === 'sibling'); if (sibOf) { const og = gen.get(sibOf.of); rel = (sibOf.half ? 'Half-' : '') + (p.sex === 'M' ? 'brother' : p.sex === 'F' ? 'sister' : 'sibling') + ' of ' + (og === 0 ? rootFirst : rootFirst + "'s " + relName(og, people.get(sibOf.of).sex)); } }
  let treePath = '/', inTree = onTree.has(id), brs = branches, brm = branch;
  if (!gen.has(id) || id === ROOTID && false) for (const t of EXTRA) if (t.T.gen.has(id) || t.T.onTree.has(id)) {
    treePath = t.path; inTree = t.T.onTree.has(id); brs = t.T.branches; brm = t.T.branch; const tg = t.T.gen.get(id);
    if (tg === 0) rel = (rel ? rel + ', ' : '') + 'start of ' + t.label; else if (tg) rel = t.T.rootFirst + "'s " + t.T.relName(tg, p.sex);
    else { const sb = t.T.layouts.full.nodes.find(n => n.id === id && n.kind === 'sibling'); if (sb) { const og = t.T.gen.get(sb.of); rel = (sb.half ? 'Half-' : '') + (p.sex === 'M' ? 'brother' : p.sex === 'F' ? 'sister' : 'sibling') + ' of ' + (og === 0 ? t.T.rootFirst : t.T.rootFirst + "'s " + t.T.relName(og, people.get(sb.of).sex)); } }
    break;
  }
  const br = brs.find(b => b.key === brm.get(id));
  const origin = origins.get(id);
  let h = '<main class="person"><p class="crumbs"><a href="' + treePath + '?focus=' + esc(id) + '">Show on tree</a>' + EXTRA.filter(t => t.root === id).map(t => ' &middot; <a href="' + esc(t.path) + '">Open ' + esc(t.label) + ' &rarr;</a>').join('') + (inTree ? '' : ' <span class="muted">(this person is not drawn on the tree; use the links below)</span>') + '</p>';
  h += '<h1 class="person-title">' + esc(p.name) + (origin?.show ? ' ' + flagImgHtml(origin, { size: 'page' }) : '') + '</h1><p class="sub">' + esc(lifespan(p)) + (rel ? ' &middot; ' + esc(rel) : '') + (br ? ' &middot; <span class="branch" style="--bc:' + esc(br.color) + '">' + esc(br.label) + ' line</span>' : '') + '</p>';
  h += '<p>Overall: ' + badge(p.confidence) + ' ' + esc(CONFTXT[p.confidence] || '') + (p.living ? ' &middot; <span class="living">Living: names, places and years only</span>' : '') + '</p>';
  if (origin?.show) {
    h += '<p class="origin-line"><span class="origin-label">Origin:</span> ' + flagImgHtml(origin, { size: 'page' }) + ' ' + esc(origin.label) + ' ' + badge(origin.confidence) + ' <span class="muted">' + esc(origin.reason) + '</span></p>';
  }
  if (p.also_known_as?.length) h += '<p class="muted">Also recorded as: ' + p.also_known_as.map(esc).join('; ') + '</p>';
  h += '<section><h2>Life events</h2><table class="facts">' + evRow('Born', p.birth) + evRow('Died', p.death) + evRow('Buried', p.burial);
  if (!p.birth && !p.death && !p.burial) h += '<tr><td class="muted">No dates or places recorded' + (p.living ? ' (living person)' : '') + '.</td></tr>';
  h += '</table></section>';
  // family
  h += '<section><h2>Family</h2><dl class="fam">';
  const f = p.parents?.father, m = p.parents?.mother;
  h += '<dt>Parents ' + (p.parents ? badge(p.parents.confidence) : '') + '</dt><dd>' + ([f, m].filter(Boolean).map(plink).join('<br>') || '<span class="muted">Not identified</span>') + '</dd>';
  const sp = spouses.get(id); const named = (p.spouses || []).filter(s => s.name);
  if ((sp && sp.size) || named.length) {
    h += '<dt>Spouse(s)</dt><dd>';
    for (const [sid, rec] of sp || []) { const mm = rec.marriage; h += '<div>' + plink(sid) + (mm ? ' &middot; married ' + esc([mm.date, mm.place].filter(Boolean).join(', ')) + ' ' + badge(mm.confidence) + cite(mm.sources) : '') + '</div>'; }
    for (const s of named) { const mm = s.marriage; h += '<div>' + esc(s.name) + ' <span class="muted">(no page)</span>' + (mm ? ' &middot; married ' + esc([mm.date, mm.place].filter(Boolean).join(', ')) + ' ' + badge(mm.confidence) + cite(mm.sources) : (s.confidence ? ' ' + badge(s.confidence) : '')) + (s.note ? ' <span class="muted">' + esc(s.note) + '</span>' : '') + '</div>'; }
    h += '</dd>';
  }
  const ch = children.get(id) || [];
  if (ch.length) h += '<dt>Children</dt><dd>' + ch.map(c => { const cp = people.get(c); const other = [cp.parents?.father, cp.parents?.mother].find(x => x && x !== id); return plink(c) + ' ' + badge(cp.parents?.confidence) + (other && (spouses.get(id)?.size || 0) > 1 ? ' <span class="muted">with ' + esc(people.get(other).name) + '</span>' : ''); }).join('<br>') + '</dd>';
  const sibs = siblingsOf(id);
  if (sibs.length) h += '<dt>Siblings</dt><dd>' + sibs.map(([s, k]) => plink(s) + (k === 'half' ? ' <span class="muted">(half)</span>' : '')).join('<br>') + '</dd>';
  h += '</dl></section>';
  if (p.facts?.length) h += '<section><h2>Other facts</h2><ul class="factlist">' + p.facts.map(x => '<li><b>' + esc(x.type) + ':</b> ' + esc(x.text) + ' ' + badge(x.confidence) + cite(x.sources) + '</li>').join('') + '</ul></section>';
  const asText = x => typeof x === 'string' ? x : Object.entries(x || {}).map(([k, v]) => k + (v != null && v !== '' ? ': ' + v : '')).join(' ');
  if (p.conflicts?.length) h += '<section class="warn"><h2>Conflicts</h2><ul>' + p.conflicts.map(x => '<li>' + linkify(asText(x)) + '</li>').join('') + '</ul></section>';
  if (p.open_questions?.length) h += '<section class="open"><h2>Open questions</h2><ul>' + p.open_questions.map(x => '<li>' + linkify(asText(x)) + '</li>').join('') + '</ul></section>';
  if (p.notes) h += '<section><h2>Notes</h2><p class="story">' + linkify(p.notes) + '</p></section>';
  if (p.audio?.length) {
    h += '<section><h2>Audio</h2>' + p.audio.map(a => {
      const title = a.title || 'Audio';
      return '<div class="audio"><p><b>' + esc(title) + '</b>' + (a.source ? ' ' + cite([a.source]) : '') + '</p>'
        + (a.url ? '<audio controls preload="none" src="' + esc(a.url) + '"></audio><p class="muted small"><a href="' + esc(a.url) + '" rel="noopener">Open audio file</a></p>' : '')
        + '</div>';
    }).join('') + '</section>';
  }
  if (p.images?.length) {
    const hasPhoto = p.images.some(im => String(im.file || '').startsWith('photos/'));
    h += '<section><h2>' + (hasPhoto ? 'Photos &amp; records' : 'Records') + '</h2>' + p.images.map(im => '<figure class="' + (String(im.file || '').startsWith('photos/') ? 'photo' : 'record') + '"><a href="/' + esc(im.file) + '"><img loading="lazy" src="/' + esc(im.file) + '" alt="' + esc(im.caption) + '"></a><figcaption>' + esc(im.caption) + (im.source ? ' ' + cite([im.source]) + ' <a href="' + esc(sources.get(im.source).url) + '" rel="noopener">Source</a>' : '') + '</figcaption></figure>').join('') + '</section>';
  }
  // general sources (and number them)
  cite(p.sources);
  h += '<section><h2>Sources</h2><ol class="srclist">' + [...srcList.entries()].sort((a, b) => a[1] - b[1]).map(([s]) => { const src = sources.get(s); return '<li><a href="' + esc(src.url) + '" rel="noopener">' + esc(src.title) + '</a> <span class="muted">[' + esc(s) + ']</span></li>'; }).join('') + '</ol>' + (srcList.size ? '' : '<p class="muted">No sources yet.</p>') + '</section>';
  const editUrl = config.repoUrl ? config.repoUrl.replace(/\/$/, '') + '/edit/' + (config.branch || 'main') + '/data/people/' + id + '.yaml' : null;
  h += '<p class="edit">' + (editUrl ? '<a href="' + esc(editUrl) + '">Suggest a correction to this person</a>' : 'Data file: <code>data/people/' + esc(id) + '.yaml</code>') + '</p></main>';
  return page({ title: p.name + ' | ' + config.title, desc: p.name + ' ' + lifespan(p), body: h });
}

// ---------- GEDCOM ----------
const MON = { jan: 'JAN', feb: 'FEB', mar: 'MAR', apr: 'APR', may: 'MAY', jun: 'JUN', jul: 'JUL', aug: 'AUG', sep: 'SEP', oct: 'OCT', nov: 'NOV', dec: 'DEC' };
function gedDate(d) {
  if (!d) return null; const s = String(d).trim();
  let m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/); if (m && MON[m[2].toLowerCase()]) return m[1] + ' ' + MON[m[2].toLowerCase()] + ' ' + m[3];
  m = s.match(/^([A-Za-z]{3})[a-z]* (\d{4})$/); if (m && MON[m[1].toLowerCase()]) return MON[m[1].toLowerCase()] + ' ' + m[2];
  m = s.match(/^(\d{4})$/); if (m) return m[1];
  m = s.match(/^(?:about|c\.|ca\.?) (\d{4})$/i); if (m) return 'ABT ' + m[1];
  m = s.match(/^before (\d{4})$/i); if (m) return 'BEF ' + m[1];
  return '(' + s.replace(/[()]/g, '') + ')';
}
const QUAY = { C: 3, P: 2, U: 1 };
function gedcom() {
  const L = []; const ix = new Map([...people.keys()].map((id, i) => [id, '@I' + (i + 1) + '@']));
  const sx = new Map([...sources.keys()].map((id, i) => [id, '@S' + (i + 1) + '@']));
  const push = (lvl, tag, val) => { val = val == null ? '' : String(val).replace(/\r?\n/g, ' '); const first = lvl + ' ' + tag + (val ? ' ' + val : ''); if (first.length <= 240) { L.push(first); return; } L.push(first.slice(0, 240)); let rest = first.slice(240); while (rest.length) { L.push((lvl + 1) + ' CONC ' + rest.slice(0, 230)); rest = rest.slice(230); } };
  const cites = (lvl, list, conf) => { for (const s of list || []) { push(lvl, 'SOUR', sx.get(s)); if (conf) push(lvl + 1, 'QUAY', QUAY[conf]); } };
  push(0, 'HEAD'); push(1, 'SOUR', 'family-history-site'); push(2, 'NAME', config.title); push(1, 'GEDC'); push(2, 'VERS', '5.5.1'); push(2, 'FORM', 'LINEAGE-LINKED'); push(1, 'CHAR', 'UTF-8');
  push(1, 'NOTE', 'Living people are exported with names, places and years only. Confidence is given as QUAY (3 confirmed, 2 probable, 1 unverified).');
  // families
  const fams = new Map(); const famKey = (a, b) => [a || '', b || ''].join('|');
  for (const p of people.values()) { const f = p.parents?.father, m = p.parents?.mother; if (f || m) { const k = famKey(f, m); if (!fams.has(k)) fams.set(k, { husb: f, wife: m, chil: [], marr: null }); fams.get(k).chil.push(p.id); } }
  for (const [a, mp] of spouses) for (const [b, rec] of mp) {
    const pa = people.get(a), pb = people.get(b); const [h, w] = pa.sex === 'F' || pb.sex === 'M' ? [b, a] : [a, b];
    const k = famKey(h, w); if (!fams.has(k)) fams.set(k, { husb: h, wife: w, chil: [], marr: null }); if (rec.marriage && !fams.get(k).marr) fams.get(k).marr = rec.marriage;
  }
  const famIds = new Map([...fams.keys()].map((k, i) => [k, '@F' + (i + 1) + '@']));
  for (const p of people.values()) {
    push(0, ix.get(p.id), 'INDI');
    for (const [nm, type] of gedNames(p)) { push(1, 'NAME', nm); if (type) push(2, 'TYPE', type); }
    push(2, 'NOTE', 'Display name: ' + p.name);
    for (const a of p.also_known_as || []) { push(1, 'NAME', a); push(2, 'TYPE', 'aka'); }
    push(1, 'SEX', p.sex === 'M' || p.sex === 'F' ? p.sex : 'U');
    for (const [tag, k] of [['BIRT', 'birth'], ['DEAT', 'death'], ['BURI', 'burial']]) { const e = p[k]; if (!e) continue; push(1, tag); const d = gedDate(e.date); if (d) push(2, 'DATE', d); if (e.place) push(2, 'PLAC', e.place); cites(2, e.sources, e.confidence); if (!e.sources?.length && e.confidence) push(2, 'NOTE', 'Confidence ' + e.confidence); }
    if (!p.living) for (const f of p.facts || []) { push(1, 'EVEN', f.text); push(2, 'TYPE', f.type); cites(2, f.sources, f.confidence); }
    for (const c of p.conflicts || []) push(1, 'NOTE', 'Conflict: ' + c);
    for (const q of p.open_questions || []) push(1, 'NOTE', 'Open question: ' + q);
    if (p.notes) push(1, 'NOTE', p.notes);
    push(1, 'NOTE', 'Overall confidence: ' + (p.confidence || 'U') + (p.living ? '. Living person: names, places and years only.' : ''));
    cites(1, p.sources);
    for (const [k, fam] of fams) { if (fam.husb === p.id || fam.wife === p.id) push(1, 'FAMS', famIds.get(k)); if (fam.chil.includes(p.id)) push(1, 'FAMC', famIds.get(k)); }
  }
  for (const [k, fam] of fams) {
    push(0, famIds.get(k), 'FAM'); if (fam.husb) push(1, 'HUSB', ix.get(fam.husb)); if (fam.wife) push(1, 'WIFE', ix.get(fam.wife));
    if (fam.marr) { push(1, 'MARR'); const d = gedDate(fam.marr.date); if (d) push(2, 'DATE', d); if (fam.marr.place) push(2, 'PLAC', fam.marr.place); cites(2, fam.marr.sources, fam.marr.confidence); }
    for (const c of fam.chil) push(1, 'CHIL', ix.get(c));
  }
  for (const [id, s] of sources) { push(0, sx.get(id), 'SOUR'); push(1, 'TITL', s.title); push(1, 'NOTE', s.url); push(1, 'REFN', id); }
  push(0, 'TRLR');
  return L.join('\n') + '\n';
}

// ---------- write ----------
fs.rmSync(OUT, { recursive: true, force: true });
const write = (rel, content) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };
const copyDir = (from, to) => { if (!fs.existsSync(from)) return; for (const e of fs.readdirSync(from, { withFileTypes: true })) { const a = path.join(from, e.name), b = path.join(to, e.name); if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copyDir(a, b); } else { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); } } };
copyDir(path.join(ROOT, 'static'), OUT);
copyDir(path.join(ROOT, 'site', 'assets'), path.join(OUT, 'assets'));
const treeTpl = fs.readFileSync(path.join(ROOT, 'site', 'tree.html'), 'utf8');
const renderTree = (td, subtitle, nav, heading) => treeTpl
  .replaceAll('%%ROBOTS%%', config.allowIndexing ? '' : '<meta name="robots" content="noindex">').replaceAll('%%TITLE%%', esc(config.title)).replaceAll('%%SUBTITLE%%', esc(subtitle || ''))
  .replaceAll('%%TREENAV%%', nav).replaceAll('%%HEADING%%', heading ? '<div class="treehead">' + esc(heading) + '</div>' : '')
  .replace('%%DATA%%', JSON.stringify(td).replace(/</g, '\\u003c'));
write('index.html', renderTree(treeData, config.subtitle, EXTRA.map(t => '<a href="' + esc(t.path) + '">' + esc(t.navLabel || t.label) + '</a>').join(''), ''));
for (const t of EXTRA) write(t.path.replace(/^\/|\/$/g, '') + '/index.html', renderTree(t.T.treeData, t.subtitle, '<a href="/">' + esc(config.treeLabel || rootFirst + "'s tree") + '</a>', t.label));
for (const id of people.keys()) write('people/' + id + '/index.html', personPage(id));
// people index
const sorted = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
write('people/index.html', page({ title: 'People | ' + config.title, body: '<main class="list"><h1>People (' + people.size + ')</h1><input id="filter" type="search" placeholder="Filter by name" aria-label="Filter people"><ul class="plist">' + sorted.map(p => '<li data-n="' + esc((p.name + ' ' + (p.also_known_as || []).join(' ')).toLowerCase()) + '">' + plink(p.id) + ' ' + badge(p.confidence) + (gen.get(p.id) ? ' <span class="muted">' + esc(relName(gen.get(p.id), p.sex)) + '</span>' : '') + '</li>').join('') + '</ul></main><script>const f=document.getElementById("filter");f.addEventListener("input",()=>{const q=f.value.toLowerCase();for(const li of document.querySelectorAll(".plist li"))li.hidden=!li.dataset.n.includes(q)})<\/script>' }));
// sources page
const citedBy = new Map();
const note = (s, id) => { if (!citedBy.has(s)) citedBy.set(s, new Set()); citedBy.get(s).add(id); };
for (const p of people.values()) { const all = [...(p.sources || []), ...['birth', 'death', 'burial'].flatMap(k => p[k]?.sources || []), ...(p.facts || []).flatMap(f => f.sources || []), ...(p.spouses || []).flatMap(s => s.marriage?.sources || []), ...(p.images || []).map(i => i.source).filter(Boolean)]; for (const s of all) note(s, p.id); }
const types = [...new Set([...sources.values()].map(s => s.type || 'web'))].sort();
let sb = '<main class="list"><h1>Sources (' + sources.size + ')</h1><p>Every source cited anywhere on the site. Finnish church-book images are free page scans from the Genealogical Society of Finland (SSHY). FamilySearch records need a free login to open.</p><input id="filter" type="search" placeholder="Filter sources" aria-label="Filter sources">';
for (const t of types) { const list = [...sources.values()].filter(s => (s.type || 'web') === t).sort((a, b) => a.title.localeCompare(b.title)); sb += '<h2>' + esc(t.replace(/-/g, ' ')) + ' (' + list.length + ')</h2><ul class="slist">' + list.map(s => '<li id="' + esc(s.id) + '" data-n="' + esc(s.title.toLowerCase()) + '"><a href="' + esc(s.url) + '" rel="noopener">' + esc(s.title) + '</a> <span class="muted">[' + esc(s.id) + ']</span>' + (citedBy.has(s.id) ? '<div class="citedby">Cited for: ' + [...citedBy.get(s.id)].map(id => '<a href="/people/' + esc(id) + '/">' + esc(people.get(id).name) + '</a>').join(', ') + '</div>' : '<div class="citedby muted">Not cited by a person yet</div>') + '</li>').join('') + '</ul>'; }
sb += '</main><script>const f=document.getElementById("filter");f.addEventListener("input",()=>{const q=f.value.toLowerCase();for(const li of document.querySelectorAll(".slist li"))li.hidden=!li.dataset.n.includes(q)})<\/script>';
write('sources/index.html', page({ title: 'Sources | ' + config.title, body: sb }));
const about = fs.readFileSync(path.join(ROOT, 'site', 'about.html'), 'utf8');
write('about/index.html', page({ title: 'About | ' + config.title, body: '<main class="list">' + about + '</main>' }));
write('404.html', page({ title: 'Not found | ' + config.title, body: '<main class="list"><h1>Page not found</h1><p><a href="/">Back to the tree</a></p></main>' }));
write('family.ged', gedcom());
write('data/people.json', JSON.stringify([...people.values()], null, 1));
write('robots.txt', config.allowIndexing ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n');
const maxG = Math.max(...gen.values());
console.log('Built ' + people.size + ' person pages, ' + sources.size + ' sources, tree: ' + layouts.full.nodes.length + ' cards (' + layouts.compact.nodes.length + ' without siblings), deepest generation ' + maxG + ' above ' + rootFirst + '. ' + EXTRA.map(t => t.label + ': ' + t.T.layouts.full.nodes.length + ' cards, deepest generation ' + Math.max(...t.T.gen.values())).join('; ') + '. Output: dist/');

// "Mary (Weixel) Bellon" (female) -> birth name "Mary /Weixel/" plus married name "Mary /Bellon/".
function gedNames(p) {
  const clean = p.name.replace(/"[^"]*"/g, '').replace(/\s+/g, ' ').trim();
  const m = clean.match(/^(.*?)\s*\(([^)]+)\)\s*(.*)$/);
  const split = n => { const parts = n.trim().split(' '); const sur = parts.length > 1 ? parts.pop() : ''; return parts.join(' ') + ' /' + sur + '/'; };
  if (m && p.sex === 'F' && m[1] && m[3]) {
    const married = m[3].trim().split(' ').pop();
    return [[m[1].trim() + ' /' + m[2].trim() + '/', ''], [m[1].trim() + ' /' + married + '/', 'married']];
  }
  return [[split(clean.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ')), '']];
}
