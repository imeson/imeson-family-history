// Printable keepsake booklets: family sides, place hubs, and single ancestors.
// Built from existing YAML at build time; living people stay privacy-safe.
import { esc, linkify, CONFTXT } from './html.mjs';
import { collectAncestors, lifeStopsFor } from './migrations.mjs';

function yearOf(d) {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : null;
}

function lifespanLabel(p) {
  const b = yearOf(p.birth?.date);
  const d = yearOf(p.death?.date);
  if (p.living) return b ? 'b. ' + b : 'Living';
  if (!b && !d) return '';
  return (b ?? '?') + '\u2013' + (d ?? (p.death ? '?' : ''));
}

function safeDate(p, raw) {
  if (!p.living) return raw || '';
  const y = yearOf(raw);
  return y ? String(y) : '';
}

function personLink(id, people) {
  const p = people.get(id);
  if (!p) return esc(id);
  return '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>';
}

function printBar() {
  return '<p class="booklet-tools no-print"><button type="button" class="print-btn" data-print>Print / Save PDF</button>'
    + ' <a href="/booklets/">All booklets</a></p>';
}

function cover(title, subtitle, meta) {
  return '<header class="booklet-cover"><p class="booklet-kicker">Keepsake booklet</p>'
    + '<h1>' + esc(title) + '</h1>'
    + (subtitle ? '<p class="lede">' + esc(subtitle) + '</p>' : '')
    + (meta ? '<p class="booklet-meta muted">' + meta + '</p>' : '')
    + '</header>';
}

function timelineList(stops) {
  if (!stops.length) return '<p class="muted">No dated places recorded yet.</p>';
  let h = '<ol class="booklet-timeline">';
  for (const s of stops) {
    h += '<li><b>' + esc(s.label) + '</b>'
      + (s.year || s.date ? ' <span class="muted">' + esc(s.date || String(s.year)) + '</span>' : '')
      + (s.place ? '<br>' + esc(s.place) : '')
      + '</li>';
  }
  h += '</ol>';
  return h;
}

function sourcesList(ids, sources) {
  const list = [...new Set(ids || [])].map(id => sources.get(id)).filter(Boolean);
  if (!list.length) return '<p class="muted">No sources attached yet.</p>';
  return '<ol class="srclist">' + list.map(s =>
    '<li><a href="/sources/#' + esc(s.id) + '">' + esc(s.title) + '</a>'
    + ' <span class="muted">[' + esc(s.id) + ']</span></li>'
  ).join('') + '</ol>';
}

function collectSourceIds(p) {
  const ids = [];
  const add = (list) => { for (const s of list || []) if (s) ids.push(s); };
  add(p.sources);
  for (const k of ['birth', 'death', 'burial']) if (p[k]) add(p[k].sources);
  if (p.parents) add(p.parents.sources);
  for (const s of p.spouses || []) if (s.marriage) add(s.marriage.sources);
  for (const f of p.facts || []) add(f.sources);
  return ids;
}

function ancestorCard(p, people) {
  return '<li class="booklet-person">'
    + '<a href="/people/' + esc(p.id) + '/"><b>' + esc(p.name) + '</b></a>'
    + (lifespanLabel(p) ? ' <span class="muted">(' + esc(lifespanLabel(p)) + ')</span>' : '')
    + (p.birth?.place ? '<br><span class="muted">' + esc(p.birth.place) + '</span>' : '')
    + ' <a class="booklet-mini no-print" href="/booklets/person/' + esc(p.id) + '/">Open booklet</a>'
    + '</li>';
}

/** Top hubs by ancestor count for booklet index. */
export function topHubBooklets(people, placesApi, config, limit = 12) {
  const { resolvePlace, hubs } = placesApi;
  const sides = (config.sides || []).map(s => ({ ...s, ids: collectAncestors(people, s.root) }));
  const ancestorIds = new Set(sides.flatMap(s => [...s.ids]));
  const counts = new Map();
  for (const id of ancestorIds) {
    const p = people.get(id);
    if (!p || p.living) continue;
    for (const place of [p.birth?.place, p.death?.place, p.burial?.place]) {
      const hubId = resolvePlace(place);
      if (!hubId) continue;
      let rec = counts.get(hubId);
      if (!rec) rec = { hubId, people: new Set() };
      rec.people.add(id);
      counts.set(hubId, rec);
    }
  }
  return [...counts.values()]
    .map(r => {
      const hub = hubs.find(h => h.id === r.hubId);
      return {
        id: r.hubId,
        label: hub?.label || r.hubId,
        region: hub?.region || '',
        count: r.people.size,
        people: [...r.people],
      };
    })
    .filter(h => h.count >= 3)
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'))
    .slice(0, limit);
}

export function bookletsIndexHtml({ config, sides, hubs, peopleCount }) {
  let h = '<main class="booklets list">';
  h += '<h1>Keepsake booklets</h1>';
  h += '<p class="lede">Print-ready keepsakes for a family side, a place that shaped the tree, or one ancestor. Use <b>Print / Save PDF</b> (and the A+ larger-text toggle) just as on person pages. Living relatives appear as names and years only.</p>';
  h += printBar().replace('All booklets', 'Insights').replace('/booklets/', '/insights/');

  h += '<section><h2>Family sides</h2><ul class="booklet-index">';
  for (const s of sides) {
    h += '<li><a href="/booklets/side/' + esc(s.slug || s.key) + '/"><b>' + esc(s.name) + '\'s side</b></a>'
      + ' <span class="muted">' + s.count + ' ancestors</span></li>';
  }
  h += '</ul></section>';

  h += '<section><h2>Ancestral hubs</h2><p class="muted">Places with the most direct ancestors in this tree.</p><ul class="booklet-index">';
  for (const hub of hubs) {
    h += '<li><a href="/booklets/place/' + esc(hub.id) + '/"><b>' + esc(hub.label) + '</b></a>'
      + ' <span class="muted">' + hub.count + ' ancestors'
      + (hub.region ? ' · ' + esc(hub.region) : '') + '</span></li>';
  }
  h += '</ul></section>';

  h += '<section><h2>Single-ancestor booklets</h2>';
  h += '<p>Open any person page and choose <b>Open booklet</b>, or browse <a href="/people/">People</a> ('
    + peopleCount.toLocaleString('en-US') + '). Booklets skip living privacy details.</p>';
  h += '</section></main>';
  return h;
}

export function sideBookletHtml({ side, people, ancestors, sources }) {
  const list = ancestors
    .map(id => people.get(id))
    .filter(p => p && !p.living)
    .sort((a, b) => (yearOf(a.birth?.date) ?? 9999) - (yearOf(b.birth?.date) ?? 9999) || a.name.localeCompare(b.name, 'en'));

  let h = '<main class="booklet">';
  h += printBar();
  h += cover(side.name + '\'s family', 'A keepsake of direct ancestors on ' + side.name + '\'s side of the tree.',
    list.length + ' ancestors · living relatives omitted');
  h += '<section><h2>Ancestors</h2><ul class="booklet-people">';
  for (const p of list) h += ancestorCard(p, people);
  h += '</ul></section></main>';
  return h;
}

export function placeBookletHtml({ hub, people, personIds, placesApi, sources }) {
  const resolvePlace = placesApi.resolvePlace;
  const list = personIds
    .map(id => people.get(id))
    .filter(Boolean)
    .sort((a, b) => (yearOf(a.birth?.date) ?? 9999) - (yearOf(b.birth?.date) ?? 9999) || a.name.localeCompare(b.name, 'en'));

  const years = list.map(p => yearOf(p.birth?.date)).filter(Boolean);
  const y0 = years.length ? Math.min(...years) : null;
  const y1 = years.length ? Math.max(...years) : null;

  let h = '<main class="booklet">';
  h += printBar();
  h += cover(hub.label, 'Ancestors tied to this hub by birth, death, or burial.',
    [hub.region, list.length + ' people', (y0 && y1 ? y0 + '\u2013' + y1 : null)].filter(Boolean).join(' · '));

  h += '<section><h2>Who lived here</h2><ul class="booklet-people">';
  for (const p of list) {
    const ties = [];
    if (resolvePlace(p.birth?.place) === hub.id) ties.push('born');
    if (resolvePlace(p.death?.place) === hub.id || resolvePlace(p.burial?.place) === hub.id) ties.push('died/buried');
    h += '<li class="booklet-person"><a href="/people/' + esc(p.id) + '/"><b>' + esc(p.name) + '</b></a>'
      + (lifespanLabel(p) ? ' <span class="muted">(' + esc(lifespanLabel(p)) + ')</span>' : '')
      + (ties.length ? '<br><span class="muted">' + esc(ties.join(', ')) + '</span>' : '')
      + '</li>';
  }
  h += '</ul></section>';

  const srcIds = [];
  for (const p of list) srcIds.push(...collectSourceIds(p));
  h += '<section><h2>Sources</h2>' + sourcesList(srcIds, sources) + '</section>';
  h += '</main>';
  return h;
}

export function personBookletHtml({ person, people, sources, placesApi, relation }) {
  const p = person;
  const stops = placesApi
    ? lifeStopsFor(p, placesApi.resolvePlace).map(s => ({
      label: s.label,
      year: s.year,
      date: p.living ? safeDate(p, s.date) : (s.date || (s.year != null ? String(s.year) : '')),
      place: s.place,
    }))
    : [];

  // Fallback timeline from core events when no geolocated stops.
  if (!stops.length) {
    if (p.birth) stops.push({ label: 'Born', date: safeDate(p, p.birth.date) || p.birth.date, place: p.birth.place, year: yearOf(p.birth.date) });
    for (const s of p.spouses || []) {
      if (!s.marriage) continue;
      const spouse = s.person && people.get(s.person);
      stops.push({
        label: 'Married' + (spouse ? ' (' + spouse.name + ')' : s.name ? ' (' + s.name + ')' : ''),
        date: safeDate(p, s.marriage.date) || s.marriage.date,
        place: s.marriage.place,
        year: yearOf(s.marriage.date),
      });
    }
    if (p.death && !p.living) stops.push({ label: 'Died', date: p.death.date, place: p.death.place, year: yearOf(p.death.date) });
  }

  let h = '<main class="booklet booklet-person-page">';
  h += printBar();
  h += cover(p.name, relation || 'A single-ancestor keepsake',
    [lifespanLabel(p), p.confidence ? CONFTXT[p.confidence] || p.confidence : null].filter(Boolean).join(' · '));

  if (p.living) h += '<p class="living">Living: names, places and years only.</p>';

  h += '<section><h2>Life timeline</h2>' + timelineList(stops) + '</section>';

  const kin = [];
  if (p.parents?.father && people.has(p.parents.father)) kin.push({ role: 'Father', id: p.parents.father });
  if (p.parents?.mother && people.has(p.parents.mother)) kin.push({ role: 'Mother', id: p.parents.mother });
  for (const s of p.spouses || []) {
    if (s.person && people.has(s.person)) kin.push({ role: 'Spouse', id: s.person });
  }
  if (kin.length) {
    h += '<section><h2>Family</h2><ul class="booklet-kin">';
    for (const k of kin) {
      const q = people.get(k.id);
      h += '<li><span class="muted">' + esc(k.role) + ':</span> ' + personLink(k.id, people)
        + (lifespanLabel(q) ? ' <span class="muted">(' + esc(lifespanLabel(q)) + ')</span>' : '') + '</li>';
    }
    h += '</ul></section>';
  }

  const facts = (p.facts || []).filter(f => f.text);
  if (facts.length && !p.living) {
    h += '<section><h2>Facts</h2><ul class="booklet-facts">';
    for (const f of facts) {
      h += '<li><b>' + esc(f.type || 'Fact') + ':</b> ' + esc(f.text)
        + (f.confidence ? ' <span class="muted">(' + esc(CONFTXT[f.confidence] || f.confidence) + ')</span>' : '')
        + '</li>';
    }
    h += '</ul></section>';
  }

  if (p.notes && !p.living) {
    h += '<section><h2>Notes</h2><p class="story">' + linkify(p.notes) + '</p></section>';
  }

  h += '<section><h2>Sources</h2>' + sourcesList(collectSourceIds(p), sources) + '</section>';
  h += '<p class="no-print"><a href="/people/' + esc(p.id) + '/">Back to person page</a></p>';
  h += '</main>';
  return h;
}

/** Eligible person ids for single-ancestor booklets (everyone; living get scrubbed view). */
export function bookletPersonIds(people) {
  return [...people.keys()].sort();
}
