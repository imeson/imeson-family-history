#!/usr/bin/env node
// Build the static family-history site from data/ into dist/.
// Usage: node scripts/build.mjs          (build)
//        node scripts/build.mjs --check  (validate data only)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFamily } from './load.mjs';
import { validateTreeData, validateTreeJs } from './check-tree.mjs';
import { createViews, validateFrontPage } from './views.mjs';
import { esc, linkify, CONFTXT, badge } from './html.mjs';
import { computeOrigins, validateOriginRules, FLAG_META, flagImgHtml } from './origin.mjs';
import { compileNameRules, computeInsights, computeSideInsights, computeContemporaries, computeAgeAtDeathOverTime, firstGivenName, behindTheNameSlug, validateMilitary } from './insights.mjs';
import { validatePlaces, computeMigrations, lifeMapEligibleIds, collectAncestors } from './migrations.mjs';
import { validateDocuments, validateDocumentsText, documentViewerHtml, documentsIndexHtml, indexByPerson } from './documents.mjs';
import { validateChapters, chapterPageHtml, chaptersIndexHtml } from './chapters.mjs';
import { computeMysteries, mysteriesPageHtml } from './mysteries.mjs';
import { computeLifelines } from './lifelines.mjs';
import { computeOccupations } from './occupations.mjs';
import {
  bookletsIndexHtml, sideBookletHtml, placeBookletHtml, personBookletHtml,
  topHubBooklets, bookletPersonIds,
} from './booklets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const CHECK_ONLY = process.argv.includes('--check');

// ---------- load ----------
// All reading of family data goes through load.mjs; nothing below this line opens a data file.
const family = loadFamily(ROOT);
const { config, people, sources, stories: interestingStories, documents, documentsText, chapters, placesDoc, namesDoc, frontPage, aboutHtml, errors, warnings } = family;
const nameRules = compileNameRules(namesDoc);
let placesValidation = null;

// ---------- validate ----------
const CONF = new Set(['C', 'P', 'U']);
// One or two sides of the family, from site.config.json. Two sides also get a Combined view.
const SIDES = Array.isArray(config.sides) ? config.sides : [];
const TWO_SIDES = SIDES.length === 2;
const SIDE_VIEWS = [...SIDES.map(s => s.key), ...(TWO_SIDES ? ['combined'] : [])];
const DEFAULT_VIEW = SIDE_VIEWS.at(-1);
const sideNames = (join, suffix = '') => SIDES.map(s => esc(s.name) + suffix).join(join);
if (SIDES.length < 1 || SIDES.length > 2) errors.push('site.config.json: sides must list one or two sides of the family');
for (const [i, s] of SIDES.entries()) {
  const where = 'site.config.json: sides[' + i + ']';
  if (s.key !== 'ab'[i]) errors.push(where + ': key must be "' + 'ab'[i] + '"');
  if (!s.name) errors.push(where + ': missing name');
  if (!people.has(s.root)) errors.push(where + ': root "' + s.root + '" not found');
  if (!/^#[0-9a-f]{6}$/i.test(s.color || '')) errors.push(where + ': color must look like "#2f6db5"');
  if (s.slug !== undefined && !/^[a-z0-9-]+$/.test(s.slug)) errors.push(where + ': slug may use lower case letters, numbers and dashes');
}
if (SIDES[0] && SIDES[0].root !== config.rootPerson) errors.push('site.config.json: the first side must start at rootPerson');
const checkConf = (where, c) => { if (c !== undefined && !CONF.has(c)) errors.push(where + ': confidence must be C, P or U (got ' + c + ')'); };
const checkSrc = (where, list) => { for (const s of list || []) if (!sources.has(s)) errors.push(where + ': unknown source id "' + s + '" (add it to data/sources.yaml)'); };
for (const p of people.values()) {
  const w = p.id;
  if (!p.name) errors.push(w + ': missing name');
  checkConf(w, p.confidence);
  for (const k of ['birth', 'death', 'burial']) if (p[k]) { checkConf(w + '.' + k, p[k].confidence); checkSrc(w + '.' + k, p[k].sources); }
  if (p.parents) { for (const r of ['father', 'mother']) if (p.parents[r] && !people.has(p.parents[r])) errors.push(w + ': parent "' + p.parents[r] + '" not found'); checkConf(w + '.parents', p.parents.confidence); checkSrc(w + '.parents', p.parents.sources); }
  for (const s of p.spouses || []) { if (s.person && !people.has(s.person)) errors.push(w + ': spouse "' + s.person + '" not found'); if (s.marriage) { checkConf(w + '.marriage', s.marriage.confidence); checkSrc(w + '.marriage', s.marriage.sources); } }
  if (p.story !== undefined && ![].concat(p.story).every(x => typeof x === 'string')) errors.push(w + ': story must be text, or a list of paragraphs');
  for (const m of [].concat(p.story || []).join(' ').matchAll(/\[\[([a-z0-9-]+)\]\]/gi)) if (!people.has(m[1])) errors.push(w + ': story names "' + m[1] + '", which is not found');
  for (const f of p.facts || []) { checkConf(w + '.facts', f.confidence); checkSrc(w + '.facts', f.sources); }
  checkSrc(w, p.sources);
  for (const im of p.images || []) { if (!family.hasFile(im.file)) errors.push(w + ': image not found static/' + im.file); if (im.source) checkSrc(w + '.images', [im.source]); }
  for (const a of p.audio || []) { if (a.source) checkSrc(w + '.audio', [a.source]); if (!a.url) errors.push(w + ': audio entry missing url'); }
  if (p.origin && p.origin !== 'none' && typeof p.origin === 'object') {
    if (p.origin.flag && p.origin.flag !== 'none' && !FLAG_META[p.origin.flag]) errors.push(w + ': origin.flag "' + p.origin.flag + '" is not a known flag');
    checkConf(w + '.origin', p.origin.confidence);
  }
  validateMilitary(p, w, errors);
  if (p.living && JSON.stringify(p).match(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/)) warnings.push(w + ': living person has a full date in the file; the site shows only the year');
}
if (!people.has(config.rootPerson)) errors.push('site.config.json: rootPerson "' + config.rootPerson + '" not found');
for (const t of config.trees || []) {
  if (!people.has(t.root)) errors.push('site.config.json: trees[].root "' + t.root + '" not found');
}
{
  const seenStoryIds = new Set();
  const sideCounts = Object.fromEntries(SIDE_VIEWS.map(k => [k, 0]));
  for (let i = 0; i < interestingStories.length; i++) {
    const st = interestingStories[i] || {};
    const where = 'interesting-history.yaml stories[' + i + ']' + (st.id ? ' (' + st.id + ')' : '');
    if (!st.id || typeof st.id !== 'string') errors.push(where + ': missing id');
    else if (seenStoryIds.has(st.id)) errors.push(where + ': duplicate id "' + st.id + '"');
    else seenStoryIds.add(st.id);
    if (!st.title || typeof st.title !== 'string') errors.push(where + ': missing title');
    if (!st.text || typeof st.text !== 'string') errors.push(where + ': missing text');
    if (!Array.isArray(st.sides) || !st.sides.length) errors.push(where + ': sides must be a non-empty list');
    else {
      for (const side of st.sides) {
        if (!SIDE_VIEWS.includes(side)) errors.push(where + ': unknown side "' + side + '" (use ' + SIDE_VIEWS.join(', ') + ')');
        else sideCounts[side]++;
      }
    }
    const refs = new Set();
    for (const pid of st.people || []) {
      if (typeof pid !== 'string' || !pid) errors.push(where + ': people entries must be person ids');
      else refs.add(pid);
    }
    const text = String(st.text || '');
    for (const m of text.matchAll(/\[\[([a-z0-9-]+)\]\]/gi)) refs.add(m[1]);
    for (const pid of refs) {
      if (!people.has(pid)) errors.push(where + ': person id "' + pid + '" not found in data/people/');
    }
    if (!refs.size) errors.push(where + ': name at least one person in people: or [[person-id]] in text');
  }
  for (const side of SIDE_VIEWS) {
    const n = sideCounts[side];
    if (n < 7 || n > 10) {
      warnings.push('interesting-history.yaml: ' + side + ' has ' + n + ' stories (expected 7–10)');
    }
  }
}
validateFrontPage(frontPage, { people, stories: interestingStories, hasFile: family.hasFile, errors });
validateDocuments(documents, { people, sources, hasFile: family.hasFile, errors });
validateDocumentsText(documentsText, { people, errors });
validateChapters(chapters, { people, documents, sideViews: SIDE_VIEWS, errors });
if (placesDoc) {
  placesValidation = validatePlaces(placesDoc, people, errors, warnings, SIDES.map(s => s.key));
  validateOriginRules(placesDoc.origins, errors);
}
// Everything below assumes the settings and data are sound.
stopOnErrors();
const origins = computeOrigins(people, placesDoc?.origins);
{
  const anc = computeInsights(people, origins, config.rootPerson).ancestry;
  if (Math.abs(anc.sum - 1) > 1e-9) {
    errors.push('insights: ancestry for "' + config.rootPerson + '" sums to ' + (anc.sum * 100).toFixed(4) + '% (should be 100)');
  }
  for (const t of config.trees || []) {
    const other = computeInsights(people, origins, t.root).ancestry;
    if (Math.abs(other.sum - 1) > 1e-9) {
      errors.push('insights: ancestry for "' + t.root + '" sums to ' + (other.sum * 100).toFixed(4) + '% (should be 100)');
    }
  }
}
stopOnErrors();
for (const w of warnings) console.warn('warning: ' + w);
function stopOnErrors() {
  if (!errors.length) return;
  for (const w of warnings) console.warn('warning: ' + w);
  for (const e of errors) console.error('error: ' + e);
  console.error(errors.length + ' error(s).');
  process.exit(1);
}
console.log('Data OK: ' + people.size + ' people, ' + sources.size + ' sources.');
if (CHECK_ONLY) process.exit(0);

// ---------- origin flags (before living scrub; living people are later suppressed) ----------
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
  let nextK = 0;
  // g counts along this branch: a repeated ancestor can sit in two different generations.
  function block(id, side, g = 0) {
    const nodes = [], links = [];
    const p = people.get(id);
    const f = p.parents?.father, m = p.parents?.mother;
    let x = 0;
    const parents = [f, m].filter(Boolean);
    let parentKeys = [];
    if (parents.length) {
      const bs = parents.map((pid, i) => block(pid, parents.length === 2 ? (i === 0 ? 'L' : 'R') : side, g + 1));
      let merged = bs[0];
      if (bs[1]) merged = pack(bs[0], bs[1], FAMGAP);
      nodes.push(...merged.nodes); links.push(...merged.links);
      parentKeys = bs.map(b => b.selfK);
      const byK = new Map(merged.nodes.map(n => [n.k, n]));
      const px = parentKeys.map(k => byK.get(k).x);
      x = px.reduce((a, b) => a + b, 0) / px.length;
    }
    const selfK = nextK++;
    nodes.push({ id, k: selfK, x, g, kind: id === ROOTID ? 'root' : 'ancestor' });
    if (parents.length) {
      links.push({ kind: 'parent', from: parents, to: id, fk: parentKeys, tk: selfK });
      if (parents.length === 2) links.push({ kind: 'couple', a: parents[0], b: parents[1], ak: parentKeys[0], bk: parentKeys[1] });
    }
    if (withSiblings) {
      const sibs = siblingsOf(id);
      const dir = side === 'L' ? -1 : 1;
      let cx = x;
      const memberKeys = [selfK];
      for (const [sid, kind] of (dir < 0 ? sibs.slice().reverse() : sibs)) {
        cx += dir * (W + GAP);
        const sk = nextK++;
        memberKeys.push(sk);
        nodes.push({ id: sid, k: sk, x: cx, g, kind: 'sibling', half: kind === 'half', of: id });
      }
      if (sibs.length) links.push({ kind: 'sibgroup', from: parents, members: [id, ...sibs.map(s => s[0])], to: id, fk: parentKeys, mk: memberKeys, tk: selfK });
    }
    const out = mk(nodes, links);
    out.selfK = selfK;
    return out;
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
    const rx = root.nodes.find(n => n.id === ROOTID).x, byId = new Map();
    for (const n of root.nodes) if (!byId.has(n.id)) byId.set(n.id, n);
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
  const rootK = nodes.find(n => n.id === ROOTID).k;
  for (const sid of spouses.get(ROOTID)?.keys() || []) if (!nodes.some(n => n.id === sid)) { sx -= W + GAP; const sk = nextK++; nodes.push({ id: sid, k: sk, x: sx, g: 0, kind: 'spouse' }); links.push({ kind: 'couple', a: sid, b: ROOTID, ak: sk, bk: rootK }); }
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
validateTreeJs(fs.readFileSync(path.join(ROOT, 'site', 'assets', 'tree.js'), 'utf8'));
validateTreeData(treeData, '/tree/');
// Extra trees (for example a spouse's ancestors) get their own page and are linked from the root person's card.
const EXTRA = (config.trees || []).map(t => { if (!people.has(t.root)) { console.error('error: site.config.json trees: root "' + t.root + '" not found'); process.exit(1); } return { ...t, T: buildTree(t.root, t.branches || []) }; });
for (const t of EXTRA) {
  if (treeData.people[t.root]) { treeData.people[t.root].tr = t.path; treeData.people[t.root].tl = 'Open ' + (t.navLabel || t.label); }
  const back = t.T.treeData.people[ROOTID]; if (back) { back.tr = '/tree/'; back.tl = 'Open ' + (config.treeLabel || rootFirst + "'s tree"); }
  validateTreeData(t.T.treeData, t.path);
}

// ---------- theme ----------
const themeName = config.theme || 'album';
const THEME_DIR = path.join(ROOT, 'site', 'themes', themeName);
if (!/^[a-z0-9-]+$/.test(themeName) || !fs.existsSync(path.join(THEME_DIR, 'theme.mjs'))) {
  console.error('error: site.config.json: theme "' + themeName + '" not found in site/themes/');
  process.exit(1);
}
const { createTheme } = await import(pathToFileURL(path.join(THEME_DIR, 'theme.mjs')).href);
const extraRootFirst = EXTRA[0] ? String(people.get(EXTRA[0].root)?.name || '').split(' ')[0] : '';
const theme = createTheme({
  title: config.title,
  subtitle: config.subtitle || '',
  noindex: !config.allowIndexing,
  coupleRoots: [rootFirst, extraRootFirst].filter(Boolean),
  nav: [
    { href: '/tree/', label: EXTRA.length ? config.treeLabel || 'Tree' : 'Tree' },
    ...EXTRA.map(t => ({ href: t.path, label: t.navLabel || t.label })),
    { href: '/trees/', label: 'Couples' },
    { href: '/stories/', label: 'Stories' },
    { href: '/people/', label: 'People' },
    { href: '/documents/', label: 'Documents' },
    { href: '/insights/', label: 'Insights' },
    { href: '/mysteries/', label: 'Mysteries' },
    { href: '/migrations/', label: 'Migrations' },
    { href: '/sources/', label: 'Sources' },
    { href: '/about/', label: 'About' },
  ],
});
const page = theme.page;
const docsByPerson = indexByPerson(documents);
const lifeMapIds = placesValidation?.places
  ? lifeMapEligibleIds(people, placesValidation.places)
  : new Set();
const views = createViews({
  config, people, sources, stories: interestingStories, frontPage, origins,
  children, spouses, siblingsOf, lifespan, main: MAIN, extra: EXTRA,
  documentsByPerson: docsByPerson, lifeMapIds,
});
const plink = id => { const p = people.get(id); return '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>' + (lifespan(p) ? ' <span class="muted">(' + esc(lifespan(p)) + ')</span>' : ''); };

function migrationsPage(migData) {
  const y0 = migData.yearRange.min, y1 = migData.yearRange.max;
  let h = '<main class="migrations" style="' + SIDES.map(s => '--mig-' + s.key + ':' + s.color).join(';') + '">';
  h += '<div class="mig-head"><h1>Migrations</h1>';
  h += '<p class="lede">Directional moves across this family\'s footprint — birthplaces to later homes, and parent birth hubs to children\'s. Or focus on <b>one person\'s life journey</b> with the selector below. Living people are omitted. Solid arrows are confirmed (C); dashed are probable (P). Unproven (U) stays hidden unless you opt in.</p></div>';
  h += '<div class="mig-layout"><div class="mig-stage">';
  h += '<div class="mig-toolbar" role="toolbar" aria-label="Migration map controls">';
  if (TWO_SIDES) {
    h += '<div class="group" role="tablist" aria-label="Family side">';
    for (const s of SIDES) h += '<button type="button" class="mig-side-tab" data-side="' + s.key + '" aria-selected="false">' + esc(s.name) + '</button>';
    h += '<button type="button" class="mig-side-tab" data-side="combined" aria-selected="true">Combined</button>';
    h += '</div>';
  }
  h += '<div class="group mig-person-group">';
  h += '<label for="mig-person">Life journey <select id="mig-person"><option value="">All migrations</option>';
  for (const pe of migData.lifePeople || []) {
    h += '<option value="' + esc(pe.id) + '">' + esc(pe.name) + ' (' + pe.stopCount + ' stops)</option>';
  }
  h += '</select></label>';
  h += '<button type="button" class="mig-btn" id="mig-person-clear" hidden>Clear person</button>';
  h += '</div>';
  h += '<div class="group mig-year-group">';
  h += '<label for="mig-year">Year <input id="mig-year" type="range" min="' + y0 + '" max="' + y1 + '" value="' + y1 + '" aria-valuemin="' + y0 + '" aria-valuemax="' + y1 + '"> <span class="mig-year-readout" id="mig-year-out">all years</span></label>';
  h += '<label><input id="mig-show-all" type="checkbox" checked> Show all</label>';
  h += '<button type="button" class="mig-btn" id="mig-play" disabled aria-pressed="false">Play</button>';
  h += '</div>';
  h += '<div class="group mig-era-jumps no-print" role="group" aria-label="Jump to era">';
  for (const era of [1750, 1800, 1850, 1900, 1950]) {
    h += '<button type="button" class="mig-btn mig-era" data-era="' + era + '">' + era + '</button>';
  }
  h += '<button type="button" class="mig-btn mig-era" data-era="all">All years</button>';
  h += '</div>';
  h += '<div class="group">';
  h += '<label><input id="mig-include-u" type="checkbox"> Include unproven</label>';
  h += '<button type="button" class="mig-btn no-print" id="mig-print">Print / Save PDF</button>';
  h += '<button type="button" class="mig-btn no-print" id="mig-download">Download SVG</button>';
  h += '</div>';
  h += '<p class="mig-alive-readout no-print" id="mig-alive-out" hidden></p>';
  h += '<div class="group mig-view-controls no-print" role="group" aria-label="Map view">';
  h += '<button type="button" class="mig-btn" id="mig-zin" title="Zoom in" aria-label="Zoom in">+</button>';
  h += '<button type="button" class="mig-btn" id="mig-zout" title="Zoom out" aria-label="Zoom out">&minus;</button>';
  h += '<button type="button" class="mig-btn" id="mig-zreset" title="Reset view" aria-label="Reset view">Reset</button>';
  h += '<span class="mig-view-sep" aria-hidden="true"></span>';
  h += '<button type="button" class="mig-btn" id="mig-preset-all">All</button>';
  migData.views.forEach((v, i) => { h += '<button type="button" class="mig-btn" data-view="' + i + '">' + esc(v.label) + '</button>'; });
  h += '</div></div>';
  h += '<div class="mig-stories" role="group" aria-label="Featured story routes">';
  for (const s of migData.stories) {
    h += '<button type="button" class="mig-story" data-story="' + esc(s.id) + '" aria-pressed="false">' + esc(s.label) + '</button>';
  }
  h += '</div>';
  h += '<p class="mig-story-caption" id="mig-story-caption" hidden></p>';
  h += '<div class="mig-map-wrap" id="mig-map-wrap">';
  h += '<svg class="map" id="mig-svg" role="img" aria-label="World map of family migrations" viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid meet"></svg>';
  h += '<div class="mig-tooltip" id="mig-tooltip" hidden></div>';
  h += '</div></div>';
  h += '<aside class="mig-inspector" id="mig-inspector" aria-live="polite"></aside>';
  h += '</div>';
  h += '<p class="mig-legend-inline no-print">' + SIDES.map(s => '<span><i class="swatch side-' + s.key + '"></i>' + esc(s.name) + '\'s side</span>').join('') + '<span><i class="swatch dashed"></i>Dashed = probable</span><span><i class="swatch thick side-a"></i>Thicker = more people</span></p>';
  h += '</main>';
  h += '<script id="mig-data" type="application/json">' + JSON.stringify(migData).replace(/</g, '\\u003c') + '</script>';
  h += '<script src="/assets/migrations.js"><\/script>';
  return h;
}
function sideChartLabel(side) {
  const extra = (config.trees || []).find(t => t.root === side.root);
  if (extra?.label) {
    const base = extra.label.replace(/\s+family tree$/i, '').replace(/['\u2019]s$/i, '');
    return base + '\'s side';
  }
  return side.name + '\'s side';
}

function fmtAge(n) {
  if (n == null || Number.isNaN(n)) return '—';
  return (Math.round(n * 10) / 10).toFixed(1);
}

function ageDeathTable(buckets) {
  let h = '<div class="age-death-table-wrap"><table class="age-death-table">';
  h += '<caption class="visually-hidden">Age at death by birth cohort</caption>';
  h += '<thead><tr><th scope="col">Birth cohort</th><th scope="col">n</th><th scope="col">Average</th><th scope="col">Median</th></tr></thead><tbody>';
  for (const b of buckets) {
    h += '<tr' + (b.sparse ? ' class="is-sparse"' : '') + '>'
      + '<th scope="row">' + esc(b.label) + (b.sparse ? ' <span class="muted">(few)</span>' : '') + '</th>'
      + '<td>' + b.n + '</td>'
      + '<td>' + fmtAge(b.average) + '</td>'
      + '<td>' + fmtAge(b.median) + '</td>'
      + '</tr>';
  }
  h += '</tbody></table></div>';
  return h;
}

function ageDeathSvg({ svgId, title, desc, series, people, axisBuckets, yMax = 110 }) {
  const W = 860, H = 448;
  const pad = { l: 70, r: 18, t: 20, b: 70 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const buckets = axisBuckets || series[0]?.buckets || [];
  const n = Math.max(buckets.length, 1);
  const xAt = i => pad.l + (n === 1 ? plotW / 2 : (i + 0.5) * (plotW / n));
  const yAt = age => pad.t + plotH - (Math.max(0, Math.min(yMax, age)) / yMax) * plotH;
  const indexByStart = new Map(buckets.map((b, i) => [b.start, i]));

  let svg = '<svg class="age-death-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="' + svgId + '-title ' + svgId + '-desc">';
  svg += '<title id="' + svgId + '-title">' + esc(title) + '</title>';
  svg += '<desc id="' + svgId + '-desc">' + esc(desc) + '</desc>';
  svg += '<rect class="age-death-plot" x="' + pad.l + '" y="' + pad.t + '" width="' + plotW + '" height="' + plotH + '"/>';

  for (let age = 0; age <= yMax; age += 10) {
    const y = yAt(age);
    svg += '<line class="age-death-grid" x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
    svg += '<text class="age-death-ytick" x="' + (pad.l - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end">' + age + '</text>';
  }
  svg += '<text class="age-death-axis-label" transform="translate(18 ' + (pad.t + plotH / 2) + ') rotate(-90)" text-anchor="middle">Age at death</text>';

  buckets.forEach((b, i) => {
    const x = xAt(i);
    svg += '<text class="age-death-xtick" x="' + x.toFixed(1) + '" y="' + (pad.t + plotH + 22) + '" text-anchor="middle">' + b.start + '</text>';
    svg += '<text class="age-death-n' + (b.sparse ? ' is-sparse' : '') + '" x="' + x.toFixed(1) + '" y="' + (pad.t + plotH + 38) + '" text-anchor="middle">n=' + b.n + '</text>';
  });
  svg += '<text class="age-death-axis-label" x="' + (pad.l + plotW / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Birth year cohort</text>';

  svg += '<g class="age-death-scatter">';
  for (const pe of people) {
    const start = pe.birthYear - (pe.birthYear % 25);
    const i = indexByStart.get(start);
    if (i == null) continue;
    const bucket = buckets[i];
    const jitter = ((pe.id.length * 17 + pe.birthYear * 13) % 11) - 5;
    const x = xAt(i) + jitter;
    const y = yAt(pe.age);
    const tip = pe.name + ', born ' + pe.birthYear + ', died at ' + pe.age;
    const sparse = bucket?.sparse ? ' is-sparse' : '';
    const sideClass = pe.plotSide ? ' age-death-dot-' + pe.plotSide : '';
    const sideColor = pe.plotSide && pe.plotSide !== 'both' && pe.plotSide !== 'neither'
      ? (SIDES.find(s => s.key === pe.plotSide)?.color || '')
      : '';
    svg += '<a href="/people/' + esc(pe.id) + '/">'
      + '<circle class="age-death-dot' + sideClass + sparse + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2"'
      + (sideColor ? ' style="fill:' + esc(sideColor) + '"' : '') + '>'
      + '<title>' + esc(tip) + '</title></circle></a>';
  }
  svg += '</g>';

  for (const s of series) {
    const ptsAvg = [];
    const ptsMed = [];
    s.buckets.forEach(b => {
      const i = indexByStart.get(b.start);
      if (i == null) return;
      ptsAvg.push({ x: xAt(i), y: yAt(b.average), sparse: b.sparse, n: b.n, label: b.label, avg: b.average, med: b.median });
      ptsMed.push({ x: xAt(i), y: yAt(b.median), sparse: b.sparse });
    });
    const line = (pts, cls) => {
      // Draw only through full cohorts (n >= 3). Sparse cohorts stay as faded dots.
      const runs = [];
      let run = [];
      for (const p of pts) {
        if (p.sparse) {
          if (run.length) runs.push(run);
          run = [];
        } else {
          run.push(p);
        }
      }
      if (run.length) runs.push(run);
      return runs.filter(r => r.length >= 2).map(r =>
        '<polyline class="' + cls + '" fill="none" points="'
        + r.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ') + '"'
        + (s.color ? ' style="stroke:' + esc(s.color) + '"' : '')
        + '/>'
      ).join('');
    };
    svg += '<g class="age-death-series age-death-series-' + esc(s.key) + '">';
    svg += line(ptsAvg, 'age-death-avg');
    svg += line(ptsMed, 'age-death-med');
    ptsAvg.forEach((p, idx) => {
      const med = ptsMed[idx];
      svg += '<circle class="age-death-avg-dot' + (p.sparse ? ' is-sparse' : '') + '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.4"'
        + (s.color ? ' style="fill:' + esc(s.color) + '"' : '') + '>'
        + '<title>' + esc(s.label + ', ' + p.label + ': average ' + fmtAge(p.avg) + ', n=' + p.n) + '</title></circle>';
      svg += '<circle class="age-death-med-dot' + (p.sparse ? ' is-sparse' : '') + '" cx="' + med.x.toFixed(1) + '" cy="' + med.y.toFixed(1) + '" r="3.6"'
        + (s.color ? ' style="stroke:' + esc(s.color) + '"' : '') + '>'
        + '<title>' + esc(s.label + ', ' + p.label + ': median ' + fmtAge(p.med) + ', n=' + p.n) + '</title></circle>';
    });
    svg += '</g>';
  }

  svg += '</svg>';
  return svg;
}

function renderAgeAtDeathSection() {
  const data = computeAgeAtDeathOverTime(people, SIDES);
  for (const w of data.warnings) console.warn('warning: age-at-death: ' + w);
  const ex = data.excluded;
  const excludedTotal = people.size - data.included;
  console.log(
    'Age at death: ' + data.included + ' included, ' + excludedTotal + ' excluded ('
    + ex.living + ' living, '
    + (ex.missingBoth + ex.missingBirth + ex.missingDeath) + ' missing birth or death year, '
    + (ex.rangeBirth + ex.rangeDeath) + ' range-only dates, '
    + ex.impossible + ' impossible ages).'
  );

  const sideMeta = SIDES.map(s => ({ ...s, chartLabel: sideChartLabel(s) }));
  const viewKeys = ['combined', ...SIDES.map(s => s.key), ...(TWO_SIDES ? ['overlay'] : [])];
  const filters = [
    { key: 'all', label: 'All deaths' },
    { key: 'survived', label: 'Survived childhood (lived past 5)' },
  ];

  function peopleFor(view, filter) {
    let rows = data.people;
    if (view === 'combined' || view === 'overlay') rows = data.people;
    else rows = data.people.filter(p => p.sides.includes(view));
    if (filter === 'survived') rows = rows.filter(p => p.age > 5);
    if (view === 'overlay') {
      return rows.map(p => ({
        ...p,
        plotSide: p.sides.length > 1 ? 'both' : (p.sides[0] || 'neither'),
      }));
    }
    return rows;
  }

  function seriesFor(view, filter) {
    if (view === 'overlay') {
      return sideMeta.map(s => ({
        key: s.key,
        label: s.chartLabel,
        color: s.color,
        buckets: data.views[s.key][filter].buckets,
      }));
    }
    const stats = data.views[view][filter];
    const label = view === 'combined' ? 'Combined' : (sideMeta.find(s => s.key === view)?.chartLabel || view);
    const color = view === 'combined' ? null : sideMeta.find(s => s.key === view)?.color;
    return [{ key: view, label, color, buckets: stats.buckets }];
  }

  function panelHtml(view, filter, visible) {
    const stats = view === 'overlay'
      ? null
      : data.views[view][filter];
    const series = seriesFor(view, filter);
    const scatter = peopleFor(view, filter);
    const axisBuckets = view === 'overlay'
      ? data.views.combined[filter].buckets
      : data.views[view][filter].buckets;
    const title = (view === 'overlay' ? 'Both sides' : (view === 'combined' ? 'Combined' : sideMeta.find(s => s.key === view)?.chartLabel))
      + ', ' + (filter === 'survived' ? 'survived childhood' : 'all deaths');
    const desc = 'Average and median age at death by 25-year birth cohort. Each faint dot is one deceased person.';
    let summary;
    if (view === 'overlay') {
      summary = sideMeta.map(s => s.chartLabel + ': ' + data.views[s.key][filter].summary).join(' ');
    } else {
      summary = stats.summary;
    }
    const svgId = 'age-death-' + view + '-' + filter;
    let h = '<div class="age-death-panel" data-age-view="' + view + '" data-age-filter="' + filter + '"' + (visible ? '' : ' hidden') + '>';
    h += '<div class="age-death-chart">' + ageDeathSvg({ svgId, title, desc, series, people: scatter, axisBuckets }) + '</div>';
    h += '<ul class="age-death-legend">';
    if (view === 'overlay') {
      for (const s of sideMeta) {
        h += '<li><i class="age-death-swatch" style="background:' + esc(s.color) + '"></i>' + esc(s.chartLabel) + ' average</li>';
      }
    } else {
      h += '<li><i class="age-death-swatch age-death-swatch-avg"></i>Average</li>';
    }
    h += '<li><i class="age-death-swatch age-death-swatch-med"></i>Median</li>';
    h += '<li><i class="age-death-swatch age-death-swatch-dot"></i>Each person</li>';
    h += '</ul>';
    h += '<p class="age-death-summary">' + esc(summary) + '</p>';
    if (view === 'overlay') {
      for (const s of sideMeta) {
        h += '<h3>' + esc(s.chartLabel) + '</h3>';
        h += ageDeathTable(data.views[s.key][filter].buckets);
      }
    } else {
      h += ageDeathTable(stats.buckets);
    }
    h += '</div>';
    return h;
  }

  let h = '<section id="age-at-death"><h2>Age at death over time</h2>';
  h += '<p>How long deceased relatives lived, grouped by the 25-year span they were born in. Living relatives are omitted. A cohort with fewer than three people is shown faded, with its count.</p>';
  h += '<div class="age-death-controls no-print">';
  h += '<div class="insight-sides" role="tablist" aria-label="Age at death view">';
  const viewButtons = [
    { key: 'combined', label: 'Combined' },
    ...sideMeta.map(s => ({ key: s.key, label: s.chartLabel })),
    ...(TWO_SIDES ? [{ key: 'overlay', label: 'Both sides' }] : []),
  ];
  for (const v of viewButtons) {
    h += '<button type="button" class="age-death-tab" data-age-view="' + v.key + '" aria-selected="' + (v.key === 'combined' ? 'true' : 'false') + '">' + esc(v.label) + '</button>';
  }
  h += '</div>';
  h += '<div class="age-death-filters" role="group" aria-label="Which deaths to include">';
  for (const f of filters) {
    h += '<button type="button" class="age-death-filter" data-age-filter="' + f.key + '" aria-pressed="' + (f.key === 'all' ? 'true' : 'false') + '">' + esc(f.label) + '</button>';
  }
  h += '</div></div>';

  for (const view of viewKeys) {
    for (const f of filters) {
      h += panelHtml(view, f.key, view === 'combined' && f.key === 'all');
    }
  }

  h += '<p class="muted small">Infant and early-childhood deaths pull the earlier averages down. “Survived childhood” keeps only people who lived past age 5, so the later rise is easier to see.</p>';
  h += '<p class="muted small">Ages use birth year and death year, or completed years when both dates are exact days. Dates that are only a range, and ages under 0 or over 110, are left out. Cohorts follow birth year, from the 1500s to today.</p>';
  h += '<script>(function(){'
    + 'var root=document.getElementById("age-at-death");if(!root)return;'
    + 'var view="combined",filter="all";'
    + 'function show(){'
    + 'root.querySelectorAll(".age-death-panel").forEach(function(p){p.hidden=!(p.dataset.ageView===view&&p.dataset.ageFilter===filter)});'
    + 'root.querySelectorAll(".age-death-tab").forEach(function(b){b.setAttribute("aria-selected",b.dataset.ageView===view?"true":"false")});'
    + 'root.querySelectorAll(".age-death-filter").forEach(function(b){b.setAttribute("aria-pressed",b.dataset.ageFilter===filter?"true":"false")});'
    + '}'
    + 'root.querySelectorAll(".age-death-tab").forEach(function(b){b.addEventListener("click",function(){view=b.dataset.ageView;show()})});'
    + 'root.querySelectorAll(".age-death-filter").forEach(function(b){b.addEventListener("click",function(){filter=b.dataset.ageFilter;show()})});'
    + '})()<\/script>';
  h += '</section>';
  return h;
}

function occRoleBlock(stats, { heading } = {}) {
  let h = '<div class="occ-scope" data-occ-scope>';
  if (heading) h += '<h3>' + esc(heading) + '</h3>';
  if (!stats.roles.length) {
    h += '<p class="muted">No occupations recorded for this view.</p>';
    h += '</div>';
    return h;
  }
  h += '<div class="occ-roles no-print" role="group" aria-label="Trade">';
  stats.roles.forEach((role, i) => {
    h += '<button type="button" class="mig-btn" data-occ-role="' + esc(role.key) + '" aria-pressed="' + (i === 0 ? 'true' : 'false') + '">'
      + esc(role.label) + ' (' + role.count + ')</button>';
  });
  h += '</div>';
  stats.roles.forEach((role, i) => {
    h += '<div data-occ-panel="' + esc(role.key) + '"' + (i === 0 ? '' : ' hidden') + '>';
    h += '<ul class="insight-mil">';
    for (const pe of role.people) {
      h += '<li><a href="/people/' + esc(pe.id) + '/">' + esc(pe.name) + '</a>'
        + (pe.trade ? ' <span class="muted">\u2014 ' + esc(pe.trade) + '</span>' : '')
        + '</li>';
    }
    h += '</ul></div>';
  });
  h += '<p class="muted small">' + stats.total + ' people with a recorded trade or matching note.</p>';
  h += '</div>';
  return h;
}

function renderOccupationsSection(occ, sideMeta) {
  let h = '<section id="occupations"><h2>Trades &amp; occupations</h2>';
  h += '<p>Roles parsed at build time from Occupation facts and notes (farmers and <i>hemmansägare</i>, teachers, weavers, smiths, stockingers, carpenters, shoemakers, soldiers, ministers, tailors, and more). Living people are omitted.</p>';
  if (!occ.views.combined.roles.length) {
    h += '<p class="muted">No occupations recorded yet.</p>';
    h += '</section>';
    return h;
  }

  const viewButtons = [
    { key: 'combined', label: 'Combined' },
    ...sideMeta.map(s => ({ key: s.key, label: s.chartLabel })),
    ...(TWO_SIDES ? [{ key: 'overlay', label: 'Both sides' }] : []),
  ];
  if (SIDES.length) {
    h += '<div class="occ-controls no-print">';
    h += '<div class="insight-sides" role="tablist" aria-label="Trades view">';
    for (const v of viewButtons) {
      h += '<button type="button" class="occ-side-tab" data-occ-view="' + v.key + '" aria-selected="' + (v.key === 'combined' ? 'true' : 'false') + '">' + esc(v.label) + '</button>';
    }
    h += '</div></div>';
  }

  h += '<div class="occ-view" data-occ-view-panel="combined">' + occRoleBlock(occ.views.combined) + '</div>';
  for (const s of sideMeta) {
    h += '<div class="occ-view" data-occ-view-panel="' + s.key + '" hidden>' + occRoleBlock(occ.views[s.key]) + '</div>';
  }
  if (TWO_SIDES) {
    h += '<div class="occ-view occ-both" data-occ-view-panel="overlay" hidden>';
    for (const s of sideMeta) {
      h += occRoleBlock(occ.views[s.key], { heading: s.chartLabel });
    }
    h += '</div>';
  }
  h += '</section>';
  return h;
}

function insightsPage() {
  const bySide = computeSideInsights(people, origins, SIDES, nameRules);
  const nameLink = (id) => {
    const p = people.get(id);
    if (!p) return esc(id);
    return '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>';
  };
  const tocSurname = bySide[DEFAULT_VIEW].surnames.list.length;
  const tocFirst = bySide[DEFAULT_VIEW].firstNames.list.length;

  function infoTip(id, label, bodyHtml) {
    return '<button type="button" class="info-btn info-btn-sm" id="' + id + '-btn"'
      + ' aria-expanded="false" aria-controls="' + id + '"'
      + ' popovertarget="' + id + '">'
      + '<span class="info-btn-mark" aria-hidden="true">i</span>'
      + '<span class="visually-hidden">About ' + esc(label) + '</span>'
      + '</button>'
      + '<div id="' + id + '" class="info-popover info-popover-sm" popover="auto" role="note" aria-labelledby="' + id + '-btn">'
      + bodyHtml
      + '</div>';
  }

  function renderOverall(sideKey, data) {
    const o = data.overall;
    const conf = o.confidence;
    const total = o.personCount || 1;
    const pct = (n) => total ? Math.round((n / total) * 1000) / 10 : 0;
    const confRows = [
      { key: 'C', label: 'Confirmed', count: conf.C || 0 },
      { key: 'P', label: 'Probable', count: conf.P || 0 },
      { key: 'U', label: 'Unproven', count: conf.U || 0 },
    ];
    const tip = (key, label, body) => infoTip('overall-' + sideKey + '-' + key, label, body);
    const gensWho = sideKey === 'combined'
      ? sideNames(' or ') + ' (whichever line goes deeper)'
      : esc(data.label);
    let html = '';
    if (sideKey === 'combined') {
      html += '<p>Everyone in the dataset, with pedigree stats averaged 50/50 from ' + sideNames(' and ', '\'s') + ' direct lines. Living relatives count in headcount and confidence only.</p>';
    } else {
      html += '<p>People on ' + esc(data.label) + '\'s side of the tree (ancestors, descendants of those ancestors, and spouses one hop out). Living relatives count in headcount and confidence only.</p>';
    }
    html += '<div class="overall-grid">';

    html += '<div class="overall-stat"><span class="overall-stat-value">' + o.personCount.toLocaleString('en-US') + '</span>'
      + '<span class="overall-stat-label"><span class="overall-stat-label-row">People tracked</span></span></div>';

    html += '<div class="overall-stat"><span class="overall-stat-value">' + o.generations + '</span>'
      + '<span class="overall-stat-label"><span class="overall-stat-label-row">Generations traced '
      + tip('gens', 'Generations traced', '<p>Deepest direct-ancestor step above ' + gensWho + '. The root person is generation 0; each parent is one step further.</p>')
      + '</span></span></div>';

    if (o.earliestBirth) {
      html += '<div class="overall-stat"><span class="overall-stat-value">' + o.earliestBirth.year + '</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Earliest recorded birth '
        + tip('earliest', 'Earliest recorded birth', '<p>Earliest known birth year among deceased people on this tab. Living relatives are omitted, and only the year is shown.</p>')
        + '</span><span class="overall-stat-meta">' + nameLink(o.earliestBirth.id) + '</span></span></div>';
    } else {
      html += '<div class="overall-stat"><span class="overall-stat-value">—</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Earliest recorded birth</span></span></div>';
    }

    html += '<div class="overall-stat"><span class="overall-stat-value">' + o.sourcesCited.toLocaleString('en-US') + '</span>'
      + '<span class="overall-stat-label"><span class="overall-stat-label-row">Sources cited '
      + tip('sources', 'Sources cited', '<p>Unique source records referenced on people, facts, events, images, or audio for this tab.</p>')
      + '</span></span></div>';

    html += '<div class="overall-stat"><span class="overall-stat-value">' + o.pedigreeTracedPct.toFixed(2) + '%</span>'
      + '<span class="overall-stat-label"><span class="overall-stat-label-row">Pedigree traced '
      + tip('pedigree', 'Pedigree traced', '<p>Share of the direct-ancestor pedigree with a known nation: 100% minus &ldquo;Not yet traced&rdquo; on the ancestry chart. The nation count is how many known homelands appear in that chart.</p>')
      + '</span><span class="overall-stat-meta muted">' + o.tracedNationCount + ' nation' + (o.tracedNationCount === 1 ? '' : 's') + '</span></span></div>';

    if (o.oldestMember) {
      html += '<div class="overall-stat"><span class="overall-stat-value">' + o.oldestMember.age + '</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Oldest family member '
        + tip('oldest', 'Oldest family member', '<p>Longest-lived deceased person with clear birth and death dates (no &ldquo;about,&rdquo; &ldquo;before,&rdquo; or other uncertain ranges). Age is years completed at death.</p>')
        + '</span><span class="overall-stat-meta muted">age at death</span>'
        + '<span class="overall-stat-meta">' + nameLink(o.oldestMember.id) + '</span></span></div>';
    } else {
      html += '<div class="overall-stat"><span class="overall-stat-value">—</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Oldest family member</span></span></div>';
    }

    if (o.largestFamily) {
      const parentLinks = o.largestFamily.parents.map(p => nameLink(p.id)).join(' &amp; ');
      html += '<div class="overall-stat"><span class="overall-stat-value">' + o.largestFamily.childCount + '</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Largest family '
        + tip('largest', 'Largest family', '<p>Parent pair (or single parent, if only one is in the tree) with the most recorded children on this tab.</p>')
        + '</span><span class="overall-stat-meta muted">children</span>'
        + '<span class="overall-stat-meta">' + parentLinks + '</span></span></div>';
    } else {
      html += '<div class="overall-stat"><span class="overall-stat-value">—</span>'
        + '<span class="overall-stat-label"><span class="overall-stat-label-row">Largest family</span></span></div>';
    }

    html += '</div>';

    html += '<div class="conf-heading"><h3>Confidence breakdown</h3>'
      + tip('confidence', 'Confidence breakdown', '<p><b>C</b> confirmed, <b>P</b> probable, and <b>U</b> unproven &mdash; the same badges used on person pages. Living relatives are included in these counts.</p>')
      + '</div>';
    html += '<div class="conf-breakdown" role="img" aria-label="Confidence breakdown">';
    html += '<div class="conf-bar" aria-hidden="true">';
    for (const row of confRows) {
      if (!row.count) continue;
      html += '<span class="conf-bar-seg conf-bar-' + row.key + '" style="flex:' + row.count + '" title="' + esc(row.label) + ': ' + row.count + '"></span>';
    }
    html += '</div>';
    html += '<ul class="conf-legend">';
    for (const row of confRows) {
      html += '<li>' + badge(row.key) + ' <span class="conf-legend-label">' + esc(row.label) + '</span>'
        + ' <span class="conf-legend-nums">' + pct(row.count) + '% <span class="muted">(' + row.count + ')</span></span></li>';
    }
    html += '</ul></div>';
    return html;
  }

  function linkifyStoryText(text) {
    return esc(text).replace(/\[\[([a-z0-9-]+)\]\]/gi, (_, id) => {
      const p = people.get(id);
      if (!p) return esc(id);
      return '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>';
    });
  }

  function renderInteresting(sideKey) {
    const list = interestingStories.filter(st => (st.sides || []).includes(sideKey));
    let html = '<p>Notable people, quirky records, and memorable moments from the family tree, all backed by our sources.</p>';
    if (!list.length) {
      html += '<p class="muted">No stories curated for this tab yet.</p>';
      return html;
    }
    html += '<ul class="insight-stories">';
    for (const st of list) {
      html += '<li class="insight-story"><h3>' + esc(st.title) + '</h3><p>' + linkifyStoryText(st.text) + '</p></li>';
    }
    html += '</ul>';
    return html;
  }

  function renderAncestry(sideKey, data) {
    let html = '';
    if (sideKey === 'combined') {
      html += '<p>A 50/50 average of ' + sideNames(' and ', '\'s') + ' direct-ancestor pedigrees &mdash; the ancestry their children inherit from both sides.</p>';
    } else {
      html += '<p>' + esc(data.label) + '\'s direct-ancestor pedigree: each parent is half, down to the deepest ancestor on that line with a documented origin.</p>';
    }
    html += '<div class="nations">';
    for (const n of data.ancestry.nations) {
      const flag = n.untraced ? '' : flagImgHtml({ show: true, flag: n.flag, title: n.label, label: n.label }, { size: 'page' });
      const summary = '<span class="nation-line"><span class="nation-name">' + esc(n.label) + '</span>'
        + (flag ? ' ' + flag : '')
        + ' <span class="nation-pct">' + n.pct.toFixed(2) + '%</span></span>'
        + ((n.flag === 'de' && n.gfrShare > 0)
          ? '<span class="nation-sub">of which Germans from Russia ' + n.gfrPct.toFixed(2) + '%</span>'
          : '');
      const items = [];
      for (const r of n.people) {
        const person = people.get(r.id);
        if (!person || person.living) continue;
        const gfrNote = n.flag === 'de' && r.gfr ? ' <span class="muted">Germans from Russia</span>' : '';
        items.push('<li>' + nameLink(r.id) + gfrNote + '</li>');
      }
      if (items.length) {
        html += '<details class="nation"><summary>' + summary + '</summary><ul class="insight-anc">' + items.join('') + '</ul></details>';
      } else {
        html += '<div class="nation nation-static">' + summary + '</div>';
      }
    }
    html += '</div>';
    if (sideKey === 'combined') {
      html += '<p class="muted small">Based on documented origins in ' + sideNames(' and ', '\'s') + ' direct ancestry (averaged 50/50), not DNA. A nation is assigned only at confirmed or probable confidence, using the same origin rules as the flags on person pages. Shares are rounded to two decimals and sum to 100%.</p>';
    } else {
      html += '<p class="muted small">Based on documented origins in ' + esc(data.label) + '\'s direct ancestry, not DNA. A nation is assigned only at confirmed or probable confidence, using the same origin rules as the flags on person pages. Shares are rounded to two decimals and sum to 100%.</p>';
    }
    return html;
  }

  function renderMilitary(data) {
    const { military } = data;
    let html = '';
    if (military.confirmed.length) {
      html += '<ul class="insight-mil">';
      for (const r of military.confirmed) {
        html += '<li>' + nameLink(r.id) + (r.conflict ? ' (' + esc(r.conflict) + ')' : '') + '</li>';
      }
      html += '</ul>';
    } else {
      html += '<p class="muted">No confirmed military service recorded yet.</p>';
    }
    if (military.possible.length) {
      html += '<h3>Possible / historical</h3>';
      html += '<ul class="insight-mil">';
      for (const r of military.possible) {
        html += '<li>' + nameLink(r.id)
          + (r.conflict ? ' \u2014 ' + esc(r.conflict) : '')
          + (r.note ? ' (' + esc(r.note) + ')' : '')
          + '</li>';
      }
      html += '</ul>';
    }
    return html;
  }

  function renderSurnames(data) {
    const surnameCount = data.surnames.list.length;
    let html = '<details class="insight-fold">';
    html += '<summary><span class="insight-fold-title">Last names (' + surnameCount + ')</span></summary>';
    html += '<p>Birth surnames: the maiden name in parentheses when a married name is written that way, otherwise the surname as recorded. Sorted by how often they appear.</p>';
    html += '<ul class="insight-names">';
    for (const n of data.surnames.list) {
      html += '<li>' + esc(n.name) + ' (' + n.count + ')</li>';
    }
    html += '</ul>';
    if (namesDoc?.note) html += '<p class="muted small">' + esc(namesDoc.note) + '</p>';
    html += '</details>';
    return html;
  }

  function renderFirstNames(sideKey, data) {
    const firstCount = data.firstNames.list.length;
    let html = '<details class="insight-fold">';
    html += '<summary><span class="insight-fold-title">First names (' + firstCount + ')</span></summary>';
    html += '<p>Every first given name ' + (sideKey === 'combined' ? 'in the dataset' : 'on this side') + ', A to Z. Spelling variants such as Johann, Johan and John are counted separately.</p>';
    html += '<div class="insight-tools">';
    html += '<button type="button" class="btn-small copy-names">Copy names</button>';
    html += '<span class="copy-status visually-hidden" aria-live="polite"></span>';
    html += '</div>';
    html += '<p class="muted small">Copies the names only, one per line &mdash; handy for brainstorming baby names.</p>';
    html += '<ul class="insight-names first-names-list">';
    for (const n of data.firstNames.list) {
      const href = '/people/?first=' + encodeURIComponent(n.name);
      const slug = behindTheNameSlug(n.name);
      const bth = slug ? ' <a class="etym" href="https://www.behindthename.com/name/' + esc(slug) + '" target="_blank" rel="noopener" title="Meaning and popularity of ' + esc(n.name) + ' on Behind the Name">info</a>' : '';
      html += '<li data-name="' + esc(n.name) + '" data-count="' + n.count + '"><a href="' + esc(href) + '">' + esc(n.name) + '</a> (' + n.count + ')' + bth + '</li>';
    }
    html += '</ul>';
    if (data.firstNames.unnamed) {
      const n = data.firstNames.unnamed;
      html += '<p class="muted small">' + n + ' person' + (n === 1 ? '' : 's') + ' with no recorded given name ' + (n === 1 ? 'is' : 'are') + ' omitted.</p>';
    }
    html += '</details>';
    return html;
  }

  function sidePanels(render) {
    let html = '';
    for (const key of SIDE_VIEWS) {
      const data = bySide[key];
      const hidden = key === DEFAULT_VIEW ? '' : ' hidden';
      html += '<div class="insight-side-panel" data-side="' + key + '"'
        + ' data-surname-count="' + data.surnames.list.length + '"'
        + ' data-first-count="' + data.firstNames.list.length + '"'
        + hidden + '>' + render(key, data) + '</div>';
    }
    return html;
  }

  let h = '<main class="list insights"><h1>Insights</h1>';
  h += '<p>Names, origins, overall stats and service drawn from the people in this tree. ' + (TWO_SIDES ? 'Switch between ' + sideNames(', ', '\'s side') + ', or both. ' : '') + 'Living relatives appear in name counts and confidence totals only.</p>';

  h += '<div class="insight-controls">';
  if (TWO_SIDES) h += '<div class="insight-sides" role="tablist" aria-label="Family side">';
  if (TWO_SIDES) for (const key of SIDE_VIEWS) {
    const label = bySide[key].label;
    const selected = key === DEFAULT_VIEW;
    h += '<button type="button" class="insight-side-tab" role="tab" id="side-tab-' + key + '" data-side="' + key + '"'
      + ' aria-selected="' + (selected ? 'true' : 'false') + '"'
      + (selected ? '' : ' tabindex="-1"')
      + '>' + esc(label) + '</button>';
  }
  if (TWO_SIDES) h += '</div>';
  h += '<nav class="insight-toc" aria-label="On this page"><ul>';
  h += '<li><a href="#overall">Overall</a></li>';
  h += '<li><a href="#ancestry">Ancestry by nation</a></li>';
  h += '<li><a href="#interesting-history">Interesting History</a></li>';
  h += '<li><a href="#military">Military &amp; conflicts</a></li>';
  h += '<li><a href="#lifelines">Lifelines horizon</a></li>';
  h += '<li><a href="#contemporaries">Who was alive together</a></li>';
  h += '<li><a href="#age-at-death">Age at death over time</a></li>';
  h += '<li><a href="#occupations">Trades &amp; occupations</a></li>';
  h += '<li><a href="#surnames">Last names (<span data-toc-count="surnames">' + tocSurname + '</span>)</a></li>';
  h += '<li><a href="#first-names">First names (<span data-toc-count="first-names">' + tocFirst + '</span>)</a></li>';
  h += '<li><a href="/mysteries/">Mysteries &amp; brick walls</a></li>';
  h += '<li><a href="/booklets/">Keepsake booklets</a></li>';
  h += '</ul></nav></div>';

  // Stable section ids; each section pre-renders a panel per side, plus Combined (the last one is visible without JS).
  h += '<section id="overall"><h2>Overall</h2>';
  h += sidePanels((key, data) => renderOverall(key, data));
  h += '</section>';

  h += '<section id="ancestry">';
  h += '<div class="section-title">';
  h += '<h2 id="ancestry-heading">Ancestry by nation</h2>';
  // Declarative popover: click/tap works without JS; browser wires aria-expanded
  // and Esc / light-dismiss. Minimal JS below adds desktop hover + placement.
  h += '<button type="button" class="info-btn" id="ancestry-help-btn"'
    + ' aria-expanded="false" aria-controls="ancestry-help"'
    + ' popovertarget="ancestry-help">';
  h += '<span class="info-btn-mark" aria-hidden="true">i</span>';
  h += '<span class="visually-hidden">How these percentages work</span>';
  h += '</button>';
  h += '<div id="ancestry-help" class="info-popover" popover="auto" role="note" aria-labelledby="ancestry-help-btn">';
  h += '<ul class="info-popover-list">';
  h += '<li>These percentages are a genealogical estimate from the tree, not a DNA test. Each parent is 50%, each grandparent 25%, each great-grandparent 12.5%, and so on.</li>';
  h += '<li>A line\u2019s share goes to the homeland of the earliest ancestor on that path who has a confirmed (C) or probable (P) origin flag\u2014the same rule as the flags on person pages.</li>';
  h += '<li><b>Not yet traced</b> means research has not yet reached an immigrant with a known homeland on that line.</li>';
  h += '<li>Going deeper (finding parents of the earliest known ancestors) can shrink \u201cNot yet traced\u201d and can split a line between countries as the tree grows back.</li>';
  h += '<li>Going wider (adding siblings, cousins, or children) adds people and stories but does not change these percentages\u2014only direct ancestors count.' + (TWO_SIDES ? ' On Combined, the chart is a 50/50 average of ' + sideNames(' and ', '\u2019s') + ' pedigrees.' : '') + '</li>';
  h += '<li>DNA tests can differ: genes are inherited randomly, and DNA regions do not match modern borders.</li>';
  h += '</ul></div>';
  h += '</div>';
  h += sidePanels((key, data) => renderAncestry(key, data));
  h += '</section>';

  h += '<section id="interesting-history"><h2>Interesting History</h2>';
  h += sidePanels((key) => renderInteresting(key));
  h += '</section>';

  h += '<section id="military"><h2>Military &amp; conflicts</h2>';
  h += sidePanels((key, data) => renderMilitary(data));
  h += '</section>';

  {
    const lifelines = computeLifelines(people, SIDES);
    h += '<section id="lifelines"><h2>Lifelines horizon</h2>';
    h += '<p>Every dated direct ancestor as a hairline on a shared time axis — earliest lives at the foot, climbing toward the present. Colour marks confidence: <span class="lifeline-swatch lifeline-C"></span> confirmed, <span class="lifeline-swatch lifeline-P"></span> probable, <span class="lifeline-swatch lifeline-U"></span> unverified. Hover for a name; click through to the person. Living relatives are omitted.</p>';
    h += '<div class="lifelines-controls no-print">';
    if (TWO_SIDES) {
      h += '<div class="insight-sides" role="tablist" aria-label="Side for lifelines">';
      h += '<button type="button" class="insight-side-tab insight-side-tab-local" data-side="combined" aria-selected="true">All</button>';
      for (const s of SIDES) {
        h += '<button type="button" class="insight-side-tab insight-side-tab-local" data-side="' + s.key + '" aria-selected="false">' + esc(s.name) + '\'s side</button>';
      }
      h += '</div>';
    }
    h += '</div>';
    h += '<p class="lifelines-summary muted" id="lifelines-summary"></p>';
    h += '<div class="lifelines-frame"><div id="lifelines-chart" class="lifelines-chart" role="img" aria-label="Ancestor lifespan horizon chart"></div>';
    h += '<div id="lifelines-tip" class="lifelines-tip" hidden role="tooltip"></div></div>';
    h += '<script id="lifelines-data" type="application/json">' + JSON.stringify(lifelines).replace(/</g, '\\u003c') + '</script>';
    h += '</section>';
  }

  {
    const contemp = computeContemporaries(people, SIDES);
    const occ = computeOccupations(people, SIDES);
    const occSideMeta = SIDES.map(s => ({ ...s, chartLabel: sideChartLabel(s) }));

    h += '<section id="contemporaries"><h2>Who was alive together</h2>';
    h += '<p>Direct ancestors whose lifespans overlap. Pick a year or an ancestor to see who shared the world at the same time. Living relatives are omitted (years only on the rest of the site).</p>';
    h += '<div class="alive-controls no-print">';
    if (TWO_SIDES) {
      h += '<div class="insight-sides" role="tablist" aria-label="Side for lifespan chart">';
      h += '<button type="button" class="insight-side-tab insight-side-tab-local" data-side="combined" aria-selected="true">Combined</button>';
      for (const s of SIDES) {
        h += '<button type="button" class="insight-side-tab insight-side-tab-local" data-side="' + s.key + '" aria-selected="false">' + esc(s.name) + '</button>';
      }
      h += '</div>';
    }
    h += '<label>Year <input id="alive-year" type="range" min="' + contemp.yearMin + '" max="' + contemp.yearMax + '" value="' + contemp.yearMax + '"> <span id="alive-year-out" class="mig-year-readout">' + contemp.yearMax + '</span></label>';
    h += '<label for="alive-person">Ancestor <select id="alive-person"><option value="">Any (scrub the year)</option>';
    for (const pe of contemp.people) {
      h += '<option value="' + esc(pe.id) + '">' + esc(pe.name) + '</option>';
    }
    h += '</select></label></div>';
    h += '<p class="alive-summary" id="alive-summary"></p>';
    h += '<div id="alive-chart" class="alive-chart" role="img" aria-label="Lifespan overlap chart"></div>';
    h += '<script id="contemporaries-data" type="application/json">' + JSON.stringify(contemp).replace(/</g, '\\u003c') + '</script>';
    h += '</section>';

    h += renderAgeAtDeathSection();

    h += renderOccupationsSection(occ, occSideMeta);
  }

  h += '<section id="surnames">';
  h += sidePanels((key, data) => renderSurnames(data));
  h += '</section>';

  h += '<section id="first-names" data-sort="alpha">';
  h += sidePanels((key, data) => renderFirstNames(key, data));
  h += '</section>';

  h += '<script>(function(){'
    // Links use each side's slug (?side=blake); the page itself uses its key (a, b).
    + 'const SLUGS=' + JSON.stringify(Object.fromEntries(SIDE_VIEWS.map(k => [k, SIDES.find(s => s.key === k)?.slug || k]))) + ';'
    + 'const DEFAULT=' + JSON.stringify(DEFAULT_VIEW) + ';'
    + 'const keyOf=s=>Object.keys(SLUGS).find(k=>SLUGS[k]===String(s||"").toLowerCase());'
    + 'const tabs=[...document.querySelectorAll(".insight-side-tab")];'
    + 'const panels=[...document.querySelectorAll(".insight-side-panel")];'
    + 'function sideFromUrl(){const q=new URLSearchParams(location.search).get("side");'
    + 'if(keyOf(q))return keyOf(q);'
    + 'const raw=(location.hash||"").replace(/^#/,"");'
    + 'return keyOf((raw.match(/^side=(.+)$/i)||[])[1])||DEFAULT}'
    + 'function sectionFromHash(){const raw=(location.hash||"").replace(/^#/,"");'
    + 'return /^(overall|ancestry|interesting-history|military|lifelines|contemporaries|age-at-death|occupations|surnames|first-names)$/.test(raw)?raw:""}'
    + 'function setUrl(side,section){const url=new URL(location.href);'
    + 'if(side===DEFAULT)url.searchParams.delete("side");else url.searchParams.set("side",SLUGS[side]);'
    + 'const path=url.pathname+url.search+(section?"#"+section:"");'
    + 'history.replaceState(null,"",path)}'
    + 'function updateToc(side){const sample=panels.find(p=>p.dataset.side===side);if(!sample)return;'
    + 'const sEl=document.querySelector("[data-toc-count=surnames]");'
    + 'const fEl=document.querySelector("[data-toc-count=first-names]");'
    + 'if(sEl)sEl.textContent=sample.dataset.surnameCount;'
    + 'if(fEl)fEl.textContent=sample.dataset.firstCount}'
    + 'function showSide(side){if(!SLUGS[side])side=DEFAULT;'
    + 'tabs.forEach(t=>{const on=t.dataset.side===side;t.setAttribute("aria-selected",on?"true":"false");t.tabIndex=on?0:-1});'
    + 'panels.forEach(p=>{p.hidden=p.dataset.side!==side});'
    + 'updateToc(side);'
    + 'setUrl(side,sectionFromHash())}'
    + 'function openTarget(id){if(!id)return;const el=document.getElementById(id);if(!el)return;'
    + 'const visible=el.querySelector(".insight-side-panel:not([hidden])");'
    + 'const foldRoot=visible||el;'
    + 'const fold=foldRoot.matches("details.insight-fold")?foldRoot:foldRoot.querySelector("details.insight-fold");'
    + 'if(fold)fold.open=true;el.scrollIntoView({behavior:"smooth",block:"start"})}'
    + 'function fromHash(){const raw=location.hash.slice(1);if(!raw||/^side=/.test(raw))return;openTarget(raw)}'
    + 'tabs.forEach(t=>t.addEventListener("click",()=>showSide(t.dataset.side)));'
    + 'document.querySelectorAll(".insight-toc a[href^=\'#\']").forEach(a=>a.addEventListener("click",e=>{'
    + 'const id=(a.getAttribute("href")||"").slice(1);if(!id)return;e.preventDefault();'
    + 'setUrl(sideFromUrl(),id);openTarget(id)}));'
    + 'window.addEventListener("hashchange",fromHash);'
    + 'showSide(sideFromUrl());'
    + 'if(location.hash)fromHash();'
    + 'document.querySelectorAll(".copy-names").forEach(btn=>btn.addEventListener("click",async()=>{'
    + 'const panel=btn.closest(".insight-side-panel");'
    + 'const list=panel&&panel.querySelector(".first-names-list");'
    + 'const status=panel&&panel.querySelector(".copy-status");'
    + 'const text=[...(list?list.querySelectorAll("[data-name]"):[])].map(li=>li.dataset.name).join("\\n");'
    + 'try{await navigator.clipboard.writeText(text)}catch(e){const ta=document.createElement("textarea");ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove()}'
    + 'btn.textContent="Copied";if(status)status.textContent="Copied";setTimeout(()=>{btn.textContent="Copy names";if(status)status.textContent=""},1500)}));'
    + '(function wireInfoPopovers(){'
    + 'const fine=()=>window.matchMedia("(hover: hover) and (pointer: fine)").matches;'
    + 'document.querySelectorAll(".info-btn[popovertarget], .info-btn[aria-controls]").forEach(btn=>{'
    + 'const tipId=btn.getAttribute("popovertarget")||btn.getAttribute("aria-controls");'
    + 'const tip=tipId&&document.getElementById(tipId);'
    + 'if(!tip)return;'
    + 'const canPopover=typeof tip.showPopover==="function";'
    + 'let hoverOpen=false;let sticky=false;let leaveTimer=0;'
    + 'function setExpanded(open){btn.setAttribute("aria-expanded",open?"true":"false")}'
    + 'function isOpen(){return canPopover?tip.matches(":popover-open"):!tip.hasAttribute("hidden")}'
    + 'function place(){const r=btn.getBoundingClientRect();const pad=12;const gap=6;'
    + 'const width=Math.min(tip.offsetWidth||320,window.innerWidth-pad*2);'
    + 'let left=Math.min(Math.max(pad,r.left),window.innerWidth-pad-width);'
    + 'const spaceBelow=window.innerHeight-r.bottom-gap-pad;'
    + 'const spaceAbove=r.top-gap-pad;'
    + 'const preferBelow=spaceBelow>=Math.min(160,spaceAbove)||spaceBelow>=spaceAbove;'
    + 'const maxH=Math.max(100,preferBelow?spaceBelow:spaceAbove);'
    + 'tip.style.maxHeight=maxH+"px";tip.style.left=left+"px";tip.style.right="auto";'
    + 'if(preferBelow){tip.style.top=(r.bottom+gap)+"px";tip.style.bottom="auto"}'
    + 'else{tip.style.top="auto";tip.style.bottom=(window.innerHeight-r.top+gap)+"px"}}'
    + 'function openTip(fromHover){if(canPopover)tip.showPopover();else{tip.removeAttribute("hidden");tip.classList.add("info-popover-open")}'
    + 'setExpanded(true);place();if(fromHover)hoverOpen=true;else{sticky=true;hoverOpen=false}}'
    + 'function closeTip(){if(canPopover){if(tip.matches(":popover-open"))tip.hidePopover()}'
    + 'else{tip.setAttribute("hidden","");tip.classList.remove("info-popover-open")}'
    + 'setExpanded(false);hoverOpen=false;sticky=false}'
    + 'if(!canPopover){tip.setAttribute("hidden","");btn.removeAttribute("popovertarget")}'
    + 'btn.addEventListener("click",e=>{'
    + 'if(hoverOpen&&isOpen()){e.preventDefault();e.stopImmediatePropagation();sticky=true;hoverOpen=false;return}'
    + 'if(!canPopover){e.preventDefault();if(isOpen()&&sticky)closeTip();else openTip(false)}'
    + '},true);'
    + 'if(canPopover)tip.addEventListener("toggle",()=>{const open=tip.matches(":popover-open");setExpanded(open);'
    + 'if(open){place();if(!hoverOpen)sticky=true}else{sticky=false;hoverOpen=false}});'
    + 'btn.addEventListener("mouseenter",()=>{if(!fine())return;clearTimeout(leaveTimer);if(!isOpen())openTip(true)});'
    + 'btn.addEventListener("mouseleave",()=>{if(!fine()||!hoverOpen||sticky)return;'
    + 'leaveTimer=setTimeout(()=>{if(!tip.matches(":hover"))closeTip()},140)});'
    + 'tip.addEventListener("mouseenter",()=>clearTimeout(leaveTimer));'
    + 'tip.addEventListener("mouseleave",()=>{if(!fine()||!hoverOpen||sticky)return;closeTip()});'
    + 'document.addEventListener("keydown",e=>{if(e.key==="Escape"&&isOpen()){closeTip();btn.focus()}});'
    + 'window.addEventListener("resize",()=>{if(isOpen())place()});'
    + 'if(!canPopover)document.addEventListener("click",e=>{'
    + 'if(!isOpen())return;if(e.target===btn||btn.contains(e.target)||tip.contains(e.target))return;closeTip()});'
    + '});'
    + '})();'
    + '})()<\/script>';
  h += '<script src="/assets/insights-extra.js"><\/script>';
  h += '<script src="/assets/lifelines.js"><\/script>';
  h += '</main>';
  return h;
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
copyDir(path.join(THEME_DIR, 'assets'), path.join(OUT, 'assets', 'theme'));
const treeTpl = fs.readFileSync(path.join(ROOT, 'site', 'tree.html'), 'utf8');
const renderTree = (td, heading, subtitle, current) => {
  const parts = {
    HEAD: theme.head({ title: heading + ' | ' + config.title, desc: subtitle || '', lockZoom: true }),
    HEADER: theme.header({ current, treeSearch: true }),
    HEADING: esc(heading),
    DATA: JSON.stringify(td).replace(/</g, '\\u003c'),
  };
  return treeTpl.replace(/%%([A-Z]+)%%/g, (_, k) => parts[k]);
};
// The zoomable tree used to be the home page; keep old /?focus=... links working.
write('index.html', theme.frontPage(views.front(), { extraHead: '<script>if(/[?&]focus=/.test(location.search))location.replace("/tree/"+location.search)<\/script>' }));
write('tree/index.html', renderTree(treeData, config.treeLabel || rootFirst + "'s tree", config.subtitle, '/tree/'));
for (const t of EXTRA) write(t.path.replace(/^\/|\/$/g, '') + '/index.html', renderTree(t.T.treeData, t.label, t.subtitle, t.path));
const couples = views.couples();
write('trees/index.html', theme.couplesPage(couples));
for (const c of couples) write('trees/' + c.slug + '/index.html', theme.couplePage(c));
for (const id of people.keys()) write('people/' + id + '/index.html', theme.personPage(views.person(id)));
write('data/search.json', JSON.stringify(views.search()));
// people index (honours ?first= from Insights)
const sorted = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
const peopleLis = sorted.map(p => {
  const fn = firstGivenName(p.name);
  return '<li data-n="' + esc((p.name + ' ' + (p.also_known_as || []).join(' ')).toLowerCase()) + '"'
    + (fn ? ' data-first="' + esc(fn) + '"' : '') + '>'
    + plink(p.id) + ' ' + badge(p.confidence)
    + (gen.get(p.id) ? ' <span class="muted">' + esc(relName(gen.get(p.id), p.sex)) + '</span>' : '')
    + '</li>';
}).join('');
write('people/index.html', page({
  current: '/people/',
  title: 'People | ' + config.title,
  body: '<main class="list"><h1>People (' + people.size + ')</h1>'
    + '<p id="first-note" class="filter-note" hidden></p>'
    + '<input id="filter" type="search" placeholder="Filter by name" aria-label="Filter people">'
    + '<ul class="plist">' + peopleLis + '</ul></main>'
    + '<script>(function(){'
    + 'const f=document.getElementById("filter");'
    + 'const note=document.getElementById("first-note");'
    + 'const first=new URLSearchParams(location.search).get("first");'
    + 'const lis=[...document.querySelectorAll(".plist li")];'
    + 'const same=(a,b)=>(a||"").toLocaleLowerCase()===(b||"").toLocaleLowerCase();'
    + 'function apply(){const q=f.value.toLowerCase();for(const li of lis){const okQ=!q||li.dataset.n.includes(q);const okF=!first||same(li.dataset.first,first);li.hidden=!(okQ&&okF)}}'
    + 'if(first){const match=lis.filter(li=>same(li.dataset.first,first));const canon=(match[0]&&match[0].dataset.first)||first;'
    + 'const h1=document.querySelector("h1");if(h1)h1.textContent="People named "+canon+" ("+match.length+")";'
    + 'note.hidden=false;note.textContent="";'
    + 'const a=document.createElement("a");a.href="/people/";a.textContent="Show all people";note.append(a);}'
    + 'f.addEventListener("input",apply);apply();'
    + '})()<\/script>',
}));
// sources page
const citedBy = new Map();
const note = (s, id) => { if (!citedBy.has(s)) citedBy.set(s, new Set()); citedBy.get(s).add(id); };
for (const p of people.values()) { const all = [...(p.sources || []), ...['birth', 'death', 'burial'].flatMap(k => p[k]?.sources || []), ...(p.parents?.sources || []), ...(p.facts || []).flatMap(f => f.sources || []), ...(p.spouses || []).flatMap(s => s.marriage?.sources || []), ...(p.images || []).map(i => i.source).filter(Boolean)]; for (const s of all) note(s, p.id); }
const types = [...new Set([...sources.values()].map(s => s.type || 'web'))].sort();
let sb = '<main class="list"><h1>Sources (' + sources.size + ')</h1><p>Every source cited anywhere on the site.' + (config.sourcesNote ? ' ' + esc(config.sourcesNote) : '') + '</p><input id="filter" type="search" placeholder="Filter sources" aria-label="Filter sources">';
for (const t of types) { const list = [...sources.values()].filter(s => (s.type || 'web') === t).sort((a, b) => a.title.localeCompare(b.title)); sb += '<h2>' + esc(t.replace(/-/g, ' ')) + ' (' + list.length + ')</h2><ul class="slist">' + list.map(s => '<li id="' + esc(s.id) + '" data-n="' + esc(s.title.toLowerCase()) + '">' + (s.url ? '<a href="' + esc(s.url) + '" rel="noopener">' + esc(s.title) + '</a>' : esc(s.title)) + ' <span class="muted">[' + esc(s.id) + ']</span>' + (citedBy.has(s.id) ? '<div class="citedby">Cited for: ' + [...citedBy.get(s.id)].map(id => '<a href="/people/' + esc(id) + '/">' + esc(people.get(id).name) + '</a>').join(', ') + '</div>' : '<div class="citedby muted">Not cited by a person yet</div>') + '</li>').join('') + '</ul>'; }
sb += '</main><script>const f=document.getElementById("filter");f.addEventListener("input",()=>{const q=f.value.toLowerCase();for(const li of document.querySelectorAll(".slist li"))li.hidden=!li.dataset.n.includes(q)})<\/script>';
write('sources/index.html', page({ current: '/sources/', title: 'Sources | ' + config.title, body: sb }));
write('insights/index.html', page({ current: '/insights/', title: 'Insights | ' + config.title, desc: 'Overall stats, ancestry by nation, age at death over time, interesting history, names, and military service in this family history.', body: insightsPage() }));
{
  const mysteries = computeMysteries(people, SIDES);
  write('mysteries/index.html', page({
    current: '/mysteries/',
    title: 'Mysteries & brick walls | ' + config.title,
    desc: 'Open questions, source conflicts, and end-of-line brick walls waiting for a record.',
    body: mysteriesPageHtml(mysteries, { twoSides: TWO_SIDES }),
  }));
  console.log('Mysteries: ' + mysteries.counts.all + ' entries ('
    + mysteries.counts.brick + ' brick walls, '
    + mysteries.counts.question + ' open questions, '
    + mysteries.counts.conflict + ' conflicts).');
}
write('documents/index.html', page({
  current: '/documents/',
  title: 'Documents | ' + config.title,
  desc: 'Interactive primary-document scans with tap-to-read transcriptions.',
  body: documentsIndexHtml(documents, { people, text: documentsText }),
  extraHead: '<link rel="stylesheet" href="/assets/documents.css">',
}));
for (const doc of documents) {
  write('documents/' + doc.id + '/index.html', page({
    current: '/documents/',
    title: doc.title + ' | ' + config.title,
    desc: doc.summary || doc.subtitle || doc.title,
    body: documentViewerHtml(doc, { people, sources }),
    extraHead: '<link rel="stylesheet" href="/assets/documents.css">',
  }));
}
{
  const relationOf = (id) => views.person(id).relation;
  write('stories/index.html', page({
    current: '/stories/',
    title: 'Stories | ' + config.title,
    desc: 'Narrative chapters for family readers — who moved where, and who went with them.',
    body: chaptersIndexHtml(chapters),
    extraHead: '<link rel="stylesheet" href="/assets/stories.css">',
  }));
  for (const ch of chapters) {
    write('stories/' + ch.id + '/index.html', page({
      current: '/stories/',
      title: ch.title + ' | ' + config.title,
      desc: ch.dek || ch.title,
      body: chapterPageHtml(ch, { people, documents, documentsText, relationOf, sources }),
      extraHead: '<link rel="stylesheet" href="/assets/stories.css">',
    }));
  }
  console.log('Stories: ' + chapters.length + ' chapters. Documents: ' + documents.length + ' interactive scans.');
}
{
  if (!placesValidation?.places) {
    console.error('error: places.yaml validation failed; cannot build migrations page');
    process.exit(1);
  }
  const migData = computeMigrations(people, placesValidation.places, config);
  write('migrations/index.html', page({
    current: '/migrations/',
    title: 'Migrations | ' + config.title,
    desc: placesDoc.map?.description || 'Interactive map of family migrations.',
    body: migrationsPage(migData),
    extraHead: '<link rel="stylesheet" href="/assets/migrations.css">',
  }));
  console.log('Migrations: ' + migData.hubs.length + ' hubs, ' + migData.hops.length + ' routes, ' + (migData.lifePeople?.length || 0) + ' life journeys, years ' + migData.yearRange.min + '–' + migData.yearRange.max + '.');

  // Keepsake booklets (sides, hubs, single ancestors)
  const bookletCss = '<link rel="stylesheet" href="/assets/booklets.css">';
  const sideBooklets = SIDES.map(s => {
    const ids = [...collectAncestors(people, s.root)];
    return {
      ...s,
      slug: s.slug || s.key,
      count: ids.filter(id => people.get(id) && !people.get(id).living).length,
      ids,
    };
  });
  const hubBooklets = topHubBooklets(people, placesValidation.places, config, 14);
  write('booklets/index.html', page({
    current: '/insights/',
    title: 'Keepsake booklets | ' + config.title,
    desc: 'Print-ready keepsake booklets for family sides, ancestral hubs, and single ancestors.',
    body: bookletsIndexHtml({ config, sides: sideBooklets, hubs: hubBooklets, peopleCount: people.size }),
    extraHead: bookletCss,
  }));
  for (const s of sideBooklets) {
    write('booklets/side/' + s.slug + '/index.html', page({
      current: '/insights/',
      title: s.name + ' family booklet | ' + config.title,
      desc: 'Keepsake booklet of ancestors on ' + s.name + '\'s side.',
      body: sideBookletHtml({ side: s, people, ancestors: s.ids, sources }),
      extraHead: bookletCss,
    }));
  }
  for (const hub of hubBooklets) {
    const hubMeta = placesValidation.places.hubs.find(h => h.id === hub.id) || hub;
    write('booklets/place/' + hub.id + '/index.html', page({
      current: '/insights/',
      title: hub.label + ' booklet | ' + config.title,
      desc: 'Keepsake booklet for ancestors at ' + hub.label + '.',
      body: placeBookletHtml({
        hub: hubMeta,
        people,
        personIds: hub.people,
        placesApi: placesValidation.places,
        sources,
      }),
      extraHead: bookletCss,
    }));
  }
  let bookletPeople = 0;
  for (const id of bookletPersonIds(people)) {
    const p = people.get(id);
    const relation = views.person(id).relation;
    write('booklets/person/' + id + '/index.html', page({
      current: '/insights/',
      title: p.name + ' booklet | ' + config.title,
      desc: 'Keepsake booklet for ' + p.name + '.',
      body: personBookletHtml({
        person: p,
        people,
        sources,
        placesApi: placesValidation.places,
        relation,
      }),
      extraHead: bookletCss,
    }));
    bookletPeople++;
  }
  console.log('Booklets: ' + sideBooklets.length + ' sides, ' + hubBooklets.length + ' hubs, ' + bookletPeople + ' people.');
}
write('about/index.html', page({ current: '/about/', title: 'About | ' + config.title, body: '<main class="list prose">' + aboutHtml + '</main>' }));
write('404.html', page({ title: 'Not found | ' + config.title, body: '<main class="list"><h1>Page not found</h1><p><a href="/">Back to the front page</a></p></main>' }));
write('family.ged', gedcom());
write('data/people.json', JSON.stringify([...people.values()], null, 1));
write('robots.txt', config.allowIndexing ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n');
const maxG = Math.max(...gen.values());
const insightStats = computeSideInsights(people, origins, SIDES, nameRules);
const fmtAnc = (side) => insightStats[side].ancestry.nations.map(n => n.label + ' ' + n.pct.toFixed(2) + '%').join(', ');
const fmtNames = (side) => insightStats[side].label + ' ' + insightStats[side].firstNames.list.length + ' first / ' + insightStats[side].surnames.list.length + ' surnames';
console.log('Built ' + people.size + ' person pages, ' + sources.size + ' sources, tree: ' + layouts.full.nodes.length + ' cards (' + layouts.compact.nodes.length + ' without siblings), deepest generation ' + maxG + ' above ' + rootFirst + '. ' + EXTRA.map(t => t.label + ': ' + t.T.layouts.full.nodes.length + ' cards, deepest generation ' + Math.max(...t.T.gen.values()) + '. ').join('') + 'Insights: ' + SIDE_VIEWS.map(fmtNames).join('; ') + '. Output: dist/');
for (const side of SIDE_VIEWS) console.log('Ancestry ' + insightStats[side].label + ': ' + fmtAnc(side));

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
