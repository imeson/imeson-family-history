#!/usr/bin/env node
// Tree layout regression check: every connector resolves to one node occurrence,
// and repeated pedigree-collapse copies stay connected in their own branch.
//
// Usage: node scripts/check-tree.mjs
// Also imported by scripts/build.mjs after layouts are computed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(errors, msg) { errors.push(msg); }

export function validateTreeJs(src) {
  const errors = [];
  if (!/pos\[n\.k\]\s*=\s*n/.test(src)) fail(errors, 'tree.js: positions must be mapped by occurrence key n.k');
  if (/pos\[n\.id\]\s*=\s*n/.test(src)) fail(errors, 'tree.js: positions must not be mapped by person id');
  if (!/pos\[l\.ak\]/.test(src) || !/pos\[l\.bk\]/.test(src)) fail(errors, 'tree.js: couple links must resolve occurrence keys ak/bk');
  if (!/l\.fk/.test(src) || !/l\.tk/.test(src) || !/l\.mk/.test(src)) fail(errors, 'tree.js: parent and sibling links must resolve occurrence keys fk/tk/mk');
  if (!/cards\[el\.dataset\.k\]/.test(src) || !/cards\[n\.k\]/.test(src)) fail(errors, 'tree.js: card lookup and focus must keep occurrence keys');
  if (errors.length) {
    for (const e of errors) console.error('error: ' + e);
    throw new Error(errors.length + ' tree.js error(s).');
  }
}

function linkKeys(l) {
  if (l.kind === 'couple') return [l.ak, l.bk];
  if (l.kind === 'parent') return [...(l.fk || []), l.tk];
  if (l.kind === 'sibgroup') return [...(l.fk || []), ...(l.mk || []), l.tk];
  return [];
}

export function validateTreeData(D, label) {
  const errors = [];
  if (!D?.layouts?.compact || !D?.layouts?.full) {
    throw new Error(label + ': missing compact/full layouts');
  }
  for (const mode of ['compact', 'full']) {
    const L = D.layouts[mode];
    const where = label + ' ' + mode;
    const byK = new Map();
    const counts = new Map();
    for (const n of L.nodes) {
      if (n.k == null || n.k === '') fail(errors, where + ': node ' + n.id + ' is missing occurrence key k');
      else if (byK.has(n.k)) fail(errors, where + ': duplicate occurrence key ' + n.k);
      else byK.set(n.k, n);
      counts.set(n.id, (counts.get(n.id) || 0) + 1);
    }
    const connected = new Set();
    for (const [i, l] of L.links.entries()) {
      const keys = linkKeys(l);
      if (!keys.length) fail(errors, where + ': link ' + i + ' (' + l.kind + ') has no occurrence keys');
      for (const k of keys) {
        if (k == null || !byK.has(k)) fail(errors, where + ': link ' + i + ' (' + l.kind + ') does not resolve to a node occurrence (' + k + ')');
        else connected.add(k);
      }
      if (l.kind === 'couple') {
        const a = byK.get(l.ak), b = byK.get(l.bk);
        if (a && a.id !== l.a) fail(errors, where + ': couple ak ' + l.ak + ' is ' + a.id + ', expected ' + l.a);
        if (b && b.id !== l.b) fail(errors, where + ': couple bk ' + l.bk + ' is ' + b.id + ', expected ' + l.b);
        if (a && b && a.g !== b.g) fail(errors, where + ': couple ' + l.a + '/' + l.b + ' occurrences are in different generations');
        if (l.ak === l.bk) fail(errors, where + ': couple link resolves both partners to the same occurrence');
      } else if (l.kind === 'parent' || l.kind === 'sibgroup') {
        const child = byK.get(l.tk);
        if (child && child.id !== l.to) fail(errors, where + ': ' + l.kind + ' tk ' + l.tk + ' is ' + child.id + ', expected ' + l.to);
        const parents = (l.fk || []).map(k => byK.get(k));
        (l.from || []).forEach((id, j) => {
          const p = parents[j];
          if (p && p.id !== id) fail(errors, where + ': ' + l.kind + ' fk[' + j + '] is ' + p.id + ', expected ' + id);
          if (p && child && p.g !== child.g + 1) fail(errors, where + ': ' + l.kind + ' parent ' + id + ' occurrence is not one generation above ' + l.to);
        });
        if (l.kind === 'sibgroup') {
          const members = l.mk || [];
          const memberIds = new Set(l.members || []);
          if (members.length !== memberIds.size) fail(errors, where + ': sibgroup member keys do not match member ids');
          members.forEach(k => {
            const m = byK.get(k);
            if (m && !memberIds.has(m.id)) fail(errors, where + ': sibgroup occurrence ' + k + ' is ' + m.id + ', which is not in this sibling group');
            if (m && child && m.g !== child.g) fail(errors, where + ': sibgroup member ' + (m.id || k) + ' is not in the same generation as ' + l.to);
          });
          if (!members.includes(l.tk)) fail(errors, where + ': sibgroup tk must be the ancestor occurrence in its own branch');
        }
        // Non-fan parent links should sit over the child occurrence in this branch.
        if (l.kind === 'parent' && !l.curve && child && parents.length && parents.every(Boolean)) {
          const mx = parents.reduce((s, p) => s + p.x, 0) / parents.length;
          if (Math.abs(child.x - mx) > 2) fail(errors, where + ': parent link for ' + l.to + ' occurrence ' + l.tk + ' is not centered on its own parents');
        }
      }
    }
    for (const n of L.nodes) {
      if (n.k != null && !connected.has(n.k)) fail(errors, where + ': occurrence ' + n.k + ' of ' + n.id + ' has no connector');
    }
    for (const [id, c] of counts) {
      if (c < 2) continue;
      const occ = L.nodes.filter(n => n.id === id);
      const missing = occ.filter(n => !connected.has(n.k));
      if (missing.length) fail(errors, where + ': repeated person ' + id + ' has ' + missing.length + ' unconnected occurrence(s)');
      const keys = new Set(occ.map(n => n.k));
      if (keys.size !== occ.length) fail(errors, where + ': repeated person ' + id + ' does not have a distinct key per occurrence');
    }
  }
  if (errors.length) {
    for (const e of errors) console.error('error: ' + e);
    throw new Error(label + ': ' + errors.length + ' tree layout error(s).');
  }
}

function loadTreeHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const m = html.match(/<script id="treedata" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(file + ': missing treedata');
  return JSON.parse(m[1]);
}

function treePages(dist) {
  const pages = [];
  const treeIndex = path.join(dist, 'tree', 'index.html');
  if (fs.existsSync(treeIndex)) pages.push(['/tree/', treeIndex]);
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
  for (const t of config.trees || []) {
    const rel = String(t.path || '').replace(/^\/|\/$/g, '');
    const file = path.join(dist, rel, 'index.html');
    if (fs.existsSync(file)) pages.push([t.path, file]);
  }
  return pages;
}

function illustratedTreePages(dist) {
  const dir = path.join(dist, 'trees');
  if (!fs.existsSync(dir)) return [];
  const out = [path.join(dir, 'index.html')];
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, 'index.html');
    if (fs.existsSync(file)) out.push(file);
  }
  return out.filter(f => fs.existsSync(f));
}

function distNeedsBuild(dist) {
  const pages = treePages(dist);
  if (!pages.length) return true;
  try {
    const D = loadTreeHtml(pages[0][1]);
    return D.layouts.compact.nodes.some(n => n.k == null) || D.layouts.compact.links.some(l => l.kind === 'couple' && l.ak == null);
  } catch {
    return true;
  }
}

export function validateDist(dist = path.join(ROOT, 'dist')) {
  validateTreeJs(fs.readFileSync(path.join(ROOT, 'site', 'assets', 'tree.js'), 'utf8'));
  const pages = treePages(dist);
  if (!pages.length) throw new Error('no zoomable tree pages found under ' + dist);
  for (const [label, file] of pages) validateTreeData(loadTreeHtml(file), label);
  for (const file of illustratedTreePages(dist)) {
    const html = fs.readFileSync(file, 'utf8');
    if (html.includes('id="treedata"') || html.includes('/assets/tree.js')) {
      throw new Error(file + ': illustrated /trees/ page unexpectedly uses the zoomable tree renderer');
    }
  }
  return pages.map(([label]) => label);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const dist = path.join(ROOT, 'dist');
    if (distNeedsBuild(dist)) {
      const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], { cwd: ROOT, stdio: 'inherit' });
      if (built.status) process.exit(built.status || 1);
    }
    const pages = validateDist(dist);
    console.log('Tree OK: occurrence links on ' + pages.join(', ') + '; illustrated /trees/ pages checked.');
  } catch (e) {
    console.error(e.message || e);
    process.exit(1);
  }
}
