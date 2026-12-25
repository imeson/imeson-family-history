// Brick walls and open mysteries derived from person data.
// Sources: open_questions, conflicts, and end-of-line direct ancestors
// missing a father and/or mother. Living people are omitted entirely
// (privacy: no dossier for living relatives on this page).

import { collectAncestors } from './migrations.mjs';
import { collectSide } from './insights.mjs';
import { esc, badge } from './html.mjs';

function asText(x) {
  return typeof x === 'string' ? x : (x == null ? '' : JSON.stringify(x));
}

function yearOf(d) {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : null;
}

function lifespanLabel(p) {
  if (p.living) return yearOf(p.birth?.date) ? 'b. ' + yearOf(p.birth.date) : 'Living';
  const b = yearOf(p.birth?.date);
  const d = yearOf(p.death?.date);
  if (!b && !d) return '';
  return (b ?? '?') + '\u2013' + (d ?? (p.death ? '?' : ''));
}

/**
 * Build mystery entries for the /mysteries/ page.
 * @returns {{ entries: object[], sides: object[], counts: object }}
 */
export function computeMysteries(people, sides) {
  const sideSets = (sides || []).map(s => ({
    key: s.key,
    name: s.name,
    slug: s.slug || s.key,
    color: s.color,
    ids: collectSide(people, s.root),
    ancestors: collectAncestors(people, s.root),
  }));

  function sideOf(id) {
    const on = sideSets.filter(s => s.ids.has(id));
    if (on.length > 1) return 'both';
    if (on.length === 1) return on[0].key;
    return 'neither';
  }

  function generationOf(id) {
    let best = null;
    for (const s of sideSets) {
      if (!s.ancestors.has(id)) continue;
      // Depth from that side's root.
      let depth = 0;
      let cur = id;
      const seen = new Set();
      while (cur && people.has(cur) && !seen.has(cur)) {
        seen.add(cur);
        if (cur === s.root || !people.get(cur)?.parents) break;
        const p = people.get(cur);
        const next = p.parents?.father && s.ancestors.has(p.parents.father)
          ? p.parents.father
          : (p.parents?.mother && s.ancestors.has(p.parents.mother) ? p.parents.mother : null);
        if (!next || next === cur) break;
        cur = next;
        depth++;
      }
      if (best == null || depth < best) best = depth;
    }
    return best;
  }

  const entries = [];
  const seen = new Set(); // personId|kind|text

  function push(entry) {
    const key = entry.personId + '|' + entry.kind + '|' + entry.unlock;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(entry);
  }

  // End-of-line brick walls: direct ancestors missing father and/or mother.
  const endOfLine = new Set();
  for (const s of sideSets) {
    for (const id of s.ancestors) {
      if (id === s.root) continue;
      const p = people.get(id);
      if (!p || p.living) continue;
      const missingFather = !p.parents?.father;
      const missingMother = !p.parents?.mother;
      if (!missingFather && !missingMother) continue;
      endOfLine.add(id);
      const missing = [];
      if (missingFather) missing.push('father');
      if (missingMother) missing.push('mother');
      const unlock = missing.length === 2
        ? 'Identify both parents of ' + p.name + '.'
        : 'Identify the ' + missing[0] + ' of ' + p.name + '.';
      push({
        id: 'brick-' + id + '-' + missing.join('-'),
        personId: id,
        name: p.name,
        lifespan: lifespanLabel(p),
        confidence: p.confidence || 'U',
        side: sideOf(id),
        kind: 'brick-wall',
        priority: 'high',
        prompt: 'End of the known line — missing ' + missing.join(' and ') + '.',
        unlock,
        generation: generationOf(id),
        place: p.birth?.place || p.death?.place || '',
      });
    }
  }

  for (const p of people.values()) {
    if (p.living) continue;
    const side = sideOf(p.id);
    if (side === 'neither') continue;

    for (const q of p.open_questions || []) {
      const text = asText(q).trim();
      if (!text) continue;
      push({
        id: 'q-' + p.id + '-' + entries.length,
        personId: p.id,
        name: p.name,
        lifespan: lifespanLabel(p),
        confidence: p.confidence || 'U',
        side,
        kind: 'open-question',
        priority: endOfLine.has(p.id) ? 'high' : 'medium',
        prompt: 'Open research question.',
        unlock: text,
        generation: generationOf(p.id),
        place: p.birth?.place || '',
      });
    }

    for (const c of p.conflicts || []) {
      const text = asText(c).trim();
      if (!text) continue;
      push({
        id: 'c-' + p.id + '-' + entries.length,
        personId: p.id,
        name: p.name,
        lifespan: lifespanLabel(p),
        confidence: p.confidence || 'U',
        side,
        kind: 'conflict',
        priority: 'medium',
        prompt: 'Sources disagree — a record that settles it would close this.',
        unlock: text,
        generation: generationOf(p.id),
        place: p.birth?.place || '',
      });
    }
  }

  const RANK = { high: 0, medium: 1, low: 2 };
  entries.sort((a, b) =>
    RANK[a.priority] - RANK[b.priority]
    || (a.generation ?? 99) - (b.generation ?? 99)
    || a.name.localeCompare(b.name, 'en')
  );

  const counts = { all: entries.length, brick: 0, question: 0, conflict: 0 };
  for (const e of entries) {
    if (e.kind === 'brick-wall') counts.brick++;
    else if (e.kind === 'open-question') counts.question++;
    else if (e.kind === 'conflict') counts.conflict++;
  }

  return {
    entries,
    sides: sideSets.map(s => ({ key: s.key, name: s.name, slug: s.slug, color: s.color })),
    counts,
  };
}

export function mysteriesPageHtml(data, { twoSides = true } = {}) {
  const { entries, sides, counts } = data;
  const kindLabel = {
    'brick-wall': 'Brick wall',
    'open-question': 'Open question',
    conflict: 'Conflict',
  };

  let h = '<main class="list mysteries">';
  h += '<h1>Mysteries &amp; brick walls</h1>';
  h += '<p class="lede">Places where the paper trail runs out. Each entry names the record or parent that would close it. Living relatives are omitted.</p>';

  h += '<div class="mystery-controls no-print">';
  if (twoSides && sides.length === 2) {
    h += '<div class="insight-sides" role="tablist" aria-label="Family side">';
    h += '<button type="button" class="insight-side-tab" data-side="all" aria-selected="true">All</button>';
    for (const s of sides) {
      h += '<button type="button" class="insight-side-tab" data-side="' + esc(s.key) + '" aria-selected="false">'
        + esc(s.name) + '\'s side</button>';
    }
    h += '</div>';
  }
  h += '<div class="insight-sides" role="group" aria-label="Kind">';
  h += '<button type="button" class="insight-side-tab mystery-kind" data-kind="all" aria-pressed="true">All (' + counts.all + ')</button>';
  h += '<button type="button" class="insight-side-tab mystery-kind" data-kind="brick-wall" aria-pressed="false">Brick walls (' + counts.brick + ')</button>';
  h += '<button type="button" class="insight-side-tab mystery-kind" data-kind="open-question" aria-pressed="false">Open questions (' + counts.question + ')</button>';
  h += '<button type="button" class="insight-side-tab mystery-kind" data-kind="conflict" aria-pressed="false">Conflicts (' + counts.conflict + ')</button>';
  h += '</div>';
  h += '<p class="mystery-count muted" id="mystery-count"></p>';
  h += '</div>';

  if (!entries.length) {
    h += '<p class="muted">No open mysteries recorded yet.</p></main>';
    return h;
  }

  h += '<ul class="mystery-list" id="mystery-list">';
  for (const e of entries) {
    const sideAttr = e.side === 'both' ? sides.map(s => s.key).join(' ') : e.side;
    h += '<li class="mystery-card" data-side="' + esc(sideAttr) + '" data-kind="' + esc(e.kind) + '">';
    h += '<p class="mystery-kicker"><span class="mystery-kind-label">' + esc(kindLabel[e.kind] || e.kind) + '</span>';
    if (e.priority === 'high') h += ' <span class="mystery-priority">high priority</span>';
    if (e.lifespan) h += ' <span class="muted">· ' + esc(e.lifespan) + '</span>';
    h += ' ' + badge(e.confidence);
    h += '</p>';
    h += '<h2 class="mystery-name"><a href="/people/' + esc(e.personId) + '/">' + esc(e.name) + '</a></h2>';
    h += '<p class="mystery-prompt">' + esc(e.prompt) + '</p>';
    h += '<div class="mystery-unlock"><p class="mystery-unlock-label">What would unlock it</p>';
    h += '<p class="mystery-unlock-text">' + esc(e.unlock) + '</p></div>';
    if (e.place) h += '<p class="muted small">' + esc(e.place) + '</p>';
    h += '</li>';
  }
  h += '</ul>';

  h += '<script>(function(){'
    + 'const list=document.getElementById("mystery-list");'
    + 'const countEl=document.getElementById("mystery-count");'
    + 'const sideTabs=[...document.querySelectorAll(".mystery-controls [data-side]")];'
    + 'const kindTabs=[...document.querySelectorAll(".mystery-kind")];'
    + 'let side="all", kind="all";'
    + 'function apply(){'
    + 'let n=0;'
    + 'for(const li of list.querySelectorAll(".mystery-card")){'
    + 'const sides=(li.dataset.side||"").split(/\\s+/);'
    + 'const okSide=side==="all"||sides.includes(side)||sides.includes("both");'
    + 'const okKind=kind==="all"||li.dataset.kind===kind;'
    + 'const show=okSide&&okKind; li.hidden=!show; if(show)n++;'
    + '}'
    + 'if(countEl)countEl.textContent=n+" shown";'
    + '}'
    + 'sideTabs.forEach(btn=>btn.addEventListener("click",()=>{'
    + 'side=btn.dataset.side||"all";'
    + 'sideTabs.forEach(b=>b.setAttribute("aria-selected",b===btn?"true":"false"));'
    + 'apply();'
    + '}));'
    + 'kindTabs.forEach(btn=>btn.addEventListener("click",()=>{'
    + 'kind=btn.dataset.kind||"all";'
    + 'kindTabs.forEach(b=>b.setAttribute("aria-pressed",b===btn?"true":"false"));'
    + 'apply();'
    + '}));'
    + 'apply();'
    + '})()<\/script>';
  h += '</main>';
  return h;
}
