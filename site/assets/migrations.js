/* Interactive migrations map. Data: #mig-data JSON; basemap: /maps/*.geojson */
(function () {
  'use strict';

  const dataEl = document.getElementById('mig-data');
  if (!dataEl) return;
  const DATA = JSON.parse(dataEl.textContent);
  const hubById = new Map(DATA.hubs.map((h) => [h.id, h]));

  // Viewport in lon/lat (family footprint). Every basemap vertex and every hub
  // pin is projected through the same Web Mercator project(lon, lat).
  const WORLD = { lon0: -128, lon1: 52, lat0: 23, lat1: 67 };
  const VB = { w: 1000, h: 620, pad: 18 };

  // One or two sides of the family: { key, name, color }.
  const SIDES = DATA.sides;
  const onSide = (people, side) => people.filter((p) => p.side === side.key || p.side === 'both');

  function mercatorY(latDeg) {
    const lat = Math.max(-85.05112878, Math.min(85.05112878, latDeg));
    const rad = (lat * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + rad / 2));
  }

  const MERC = {
    x0: WORLD.lon0,
    x1: WORLD.lon1,
    y0: mercatorY(WORLD.lat0),
    y1: mercatorY(WORLD.lat1),
  };

  // Shared Web Mercator projection into the SVG viewBox (lon east+, lat north+).
  function project(lon, lat) {
    const x = VB.pad + ((lon - MERC.x0) / (MERC.x1 - MERC.x0)) * (VB.w - 2 * VB.pad);
    const y = VB.pad + ((MERC.y1 - mercatorY(lat)) / (MERC.y1 - MERC.y0)) * (VB.h - 2 * VB.pad);
    return [x, y];
  }

  function ringToPath(ring) {
    if (!ring || ring.length < 2) return '';
    // Skip antimeridian / clip-artifact rings that jump across the viewport.
    for (let i = 1; i < ring.length; i++) {
      if (Math.abs(ring[i][0] - ring[i - 1][0]) > 90) return '';
    }
    let d = '';
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      if (lon < WORLD.lon0 - 5 || lon > WORLD.lon1 + 5 || lat < WORLD.lat0 - 5 || lat > WORLD.lat1 + 5) {
        // keep points just outside for clipping continuity
      }
      const [x, y] = project(lon, lat);
      d += (i === 0 ? 'M' : 'L') + x.toFixed(2) + ',' + y.toFixed(2);
    }
    return d + 'Z';
  }

  function geomToPath(geom) {
    if (!geom) return '';
    const parts = [];
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) parts.push(ringToPath(ring));
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) for (const ring of poly) parts.push(ringToPath(ring));
    }
    return parts.join('');
  }

  // Hub markers: r=3.6 (selected 5.5) plus 1.2 stroke. Life-journey stops use r=7.5.
  const HUB_R = 3.6;
  const HUB_STROKE = 1.2;
  const LIFE_HUB_R = 7.5;
  const ARC_END_GAP_PX = 2;

  function lerp2(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function quadPoint(p0, p1, p2, t) {
    const u = 1 - t;
    return [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ];
  }

  function quadTangent(p0, p1, p2, t) {
    return [
      2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]),
      2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]),
    ];
  }

  // Convert CSS pixels to world (pre-zoom) SVG units so the gap stays constant on screen.
  function cssPxToWorld(px) {
    const svg = els.svg;
    const rect = svg && svg.getBoundingClientRect();
    const cssPerVb = rect && rect.width && rect.height
      ? Math.min(rect.width / VB.w, rect.height / VB.h)
      : 1;
    const k = (state && state.view && state.view.k) || 1;
    const cssPerWorld = cssPerVb * k;
    return cssPerWorld > 0 ? px / cssPerWorld : px;
  }

  // Largest t in [0,1] whose remaining arc length to the destination is `remain`.
  function tForRemainingArcLength(p0, p1, p2, remain) {
    const N = 80;
    const pts = new Array(N + 1);
    for (let i = 0; i <= N; i++) pts[i] = quadPoint(p0, p1, p2, i / N);
    const segs = new Array(N);
    let total = 0;
    for (let i = 0; i < N; i++) {
      segs[i] = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      total += segs[i];
    }
    // Short hops: keep a visible stub rather than swallowing the whole curve.
    const target = Math.min(remain, total * 0.45);
    if (target <= 0 || total <= 0) return 1;
    let acc = 0;
    for (let i = N - 1; i >= 0; i--) {
      const seg = segs[i];
      if (acc + seg >= target) {
        const leftover = target - acc;
        const frac = seg > 1e-9 ? leftover / seg : 0;
        return (i + 1 - frac) / N;
      }
      acc += seg;
    }
    return 0;
  }

  // de Casteljau split of a quadratic: left piece P0–Q–R keeps the original shape.
  function splitQuadLeft(p0, p1, p2, t) {
    const q = lerp2(p0, p1, t);
    const r = lerp2(p1, p2, t);
    const end = lerp2(q, r, t);
    return { ctrl: q, end };
  }

  // Curved arc between two hubs; offset for dual-side parallel curves.
  // Start stays at the origin hub. End stops a fixed screen distance before the
  // destination marker so the arrowhead sits just outside the dot at any zoom.
  function arcPath(fromHub, toHub, offsetSign, destRadius) {
    const [x1, y1] = project(fromHub.lon, fromHub.lat);
    const [x2, y2] = project(toHub.lon, toHub.lat);
    const dx = x2 - x1, dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const nx = -dy / dist, ny = dx / dist;
    const bend = Math.min(90, 18 + dist * 0.12) * (offsetSign || 1);
    const cx = mx + nx * bend;
    const cy = my + ny * bend;
    const p0 = [x1, y1], p1 = [cx, cy], p2 = [x2, y2];
    const markerR = destRadius != null ? destRadius : HUB_R;
    const stopDist = markerR + HUB_STROKE / 2 + cssPxToWorld(ARC_END_GAP_PX);
    const t = tForRemainingArcLength(p0, p1, p2, stopDist);
    const split = splitQuadLeft(p0, p1, p2, t);
    const tan = quadTangent(p0, p1, p2, t);
    return {
      d: 'M' + x1.toFixed(2) + ',' + y1.toFixed(2)
        + ' Q' + split.ctrl[0].toFixed(2) + ',' + split.ctrl[1].toFixed(2)
        + ' ' + split.end[0].toFixed(2) + ',' + split.end[1].toFixed(2),
      end: split.end,
      angle: Math.atan2(tan[1], tan[0]),
    };
  }

  function arrowHead(x, y, angle, color) {
    const size = 7;
    const a = angle;
    const x1 = x - size * Math.cos(a - 0.45);
    const y1 = y - size * Math.sin(a - 0.45);
    const x2 = x - size * Math.cos(a + 0.45);
    const y2 = y - size * Math.sin(a + 0.45);
    return '<polygon points="' + x.toFixed(1) + ',' + y.toFixed(1) + ' ' + x1.toFixed(1) + ',' + y1.toFixed(1) + ' ' + x2.toFixed(1) + ',' + y2.toFixed(1) + '" fill="' + color + '" class="arrowhead"/>';
  }

  // State
  const state = {
    side: 'combined', // 'combined' or a side's key
    showAll: true,
    year: DATA.yearRange.max,
    includeU: false,
    story: null,
    personId: null, // single-person life journey mode
    lifeStop: null, // selected stop index (1-based) in person mode
    selected: null, // { type:'hop'|'hub', id }
    hover: null,
    view: { x: 0, y: 0, k: 1 },
  };

  const els = {
    svg: document.getElementById('mig-svg'),
    gWorld: null,
    gLand: null,
    gArcs: null,
    gHubs: null,
    gLegend: null,
    tooltip: document.getElementById('mig-tooltip'),
    inspector: document.getElementById('mig-inspector'),
    yearRange: document.getElementById('mig-year'),
    yearOut: document.getElementById('mig-year-out'),
    showAll: document.getElementById('mig-show-all'),
    includeU: document.getElementById('mig-include-u'),
    play: document.getElementById('mig-play'),
    caption: document.getElementById('mig-story-caption'),
    mapWrap: document.getElementById('mig-map-wrap'),
  };

  let playTimer = null;

  function confOk(c) {
    if (c === 'U') return state.includeU;
    return c === 'C' || c === 'P';
  }

  function personOnSide(pe) {
    if (state.side === 'combined') return true;
    if (pe.side === 'both' || pe.side === state.side) return true;
    return false;
  }

  /** Was this ancestor alive in year Y? Uses birth/death from people meta. */
  function aliveInYear(pe, y) {
    const meta = DATA.people?.[pe.id];
    const b = meta?.birthYear ?? null;
    const d = meta?.deathYear ?? null;
    if (b != null && d != null) return b <= y && y <= d;
    if (b != null) return b <= y && y <= b + 100;
    if (d != null) return y <= d && y >= d - 100;
    // Fall back to the hop year when lifespan is unknown.
    if (pe.year == null) return true;
    return Math.abs(pe.year - y) <= 25;
  }

  function filterPeople(list) {
    return list.filter((pe) => confOk(pe.confidence) && personOnSide(pe) && (
      state.showAll || aliveInYear(pe, state.year)
    ));
  }

  function ancestorsAliveInYear(y) {
    const out = [];
    for (const id of Object.keys(DATA.people || {})) {
      const meta = DATA.people[id];
      if (!meta || meta.living) continue;
      if (state.side !== 'combined' && meta.side !== 'both' && meta.side !== state.side) continue;
      if (!aliveInYear({ id, year: null }, y)) continue;
      out.push(meta);
    }
    return out;
  }

  function updateAliveReadout() {
    const el = document.getElementById('mig-alive-out');
    if (!el) return;
    if (state.showAll || state.personId) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    const alive = ancestorsAliveInYear(state.year);
    const hubCounts = new Map();
    for (const pe of alive) {
      const hubId = pe.birthHub || pe.deathHub;
      if (!hubId) continue;
      hubCounts.set(hubId, (hubCounts.get(hubId) || 0) + 1);
    }
    const top = [...hubCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const topTxt = top.length
      ? top.map(([id, n]) => {
        const hub = hubById.get(id);
        return (hub?.label || id) + ' (' + n + ')';
      }).join(', ')
      : 'places still unmapped';
    el.hidden = false;
    el.textContent = alive.length
      + ' ancestor' + (alive.length === 1 ? '' : 's') + ' alive in ' + state.year
      + (alive.length ? ' · concentrated in ' + topTxt : '');
  }

  function hopVisible(hop) {
    const people = filterPeople(hop.people);
    return people.length > 0;
  }

  function hopInStory(hop) {
    if (!state.story) return true;
    const hubs = new Set(state.story.hubs);
    return hubs.has(hop.from) && hubs.has(hop.to);
  }

  function strokeForCount(n) {
    return Math.min(5.5, 1.2 + Math.log2(1 + n) * 1.15);
  }

  function bestConf(people) {
    let best = 'U';
    const rank = { C: 3, P: 2, U: 1 };
    for (const p of people) if (rank[p.confidence] > rank[best]) best = p.confidence;
    return best;
  }

  function dashForConf(c) {
    return c === 'C' ? '' : '5 4';
  }

  // ----- basemap -----
  function appendFeatures(landG, features, className) {
    for (const f of features || []) {
      const d = geomToPath(f.geometry);
      if (!d) continue;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      p.setAttribute('class', className);
      landG.appendChild(p);
    }
  }

  async function loadBasemap() {
    const [land, lakes, countries, admin1] = await Promise.all([
      fetch('/maps/land.geojson').then((r) => r.json()),
      fetch('/maps/lakes.geojson').then((r) => r.json()),
      fetch('/maps/countries.geojson').then((r) => r.json()),
      fetch('/maps/admin1.geojson').then((r) => r.json()),
    ]);
    const landG = els.gLand;
    // Land fill, then lakes as water (so Great Lakes punch through), then borders.
    appendFeatures(landG, land.features, 'land');
    appendFeatures(landG, lakes.features, 'lake');
    appendFeatures(landG, countries.features, 'country');
    appendFeatures(landG, admin1.features, 'admin1');
  }

  // Preferred label anchors for dense clusters (ox, oy, anchor).
  // Keep offsets small so labels stay next to their own hub (never drift onto another state).
  const LABEL_PREFER = {
    'scotland-central': [8, -8, 'start'],
    berwickshire: [-8, -9, 'end'],
    northumberland: [8, 9, 'start'],
    yorkshire: [-8, 9, 'end'],
    'england-general': [9, 3, 'start'],
    ulster: [-9, -4, 'end'],
    'upper-peninsula': [-8, -9, 'end'],
    'michigan-general': [7, -9, 'start'],
    'mid-michigan': [6, -9, 'start'],
    alpena: [7, -8, 'start'],
    'lanark-on': [7, -8, 'start'],
    'wakefield-qc': [7, -8, 'start'],
    'lower-st-lawrence': [7, -6, 'start'],
    'central-quebec': [6, 9, 'start'],
    'washington-co-tx': [6, -8, 'start'],
    'east-texas': [7, 8, 'start'],
    'north-texas': [6, -8, 'start'],
    pennsylvania: [6, -7, 'start'],
    illinois: [2, -11, 'start'],
    'north-carolina': [6, -8, 'start'],
  };

  // Label placement: tight nudges only — never jump far enough to land on another state.
  function placeLabels(activeHubIds) {
    const placed = [];
    const labels = [];
    const priority = [...activeHubIds].map((id) => hubById.get(id)).filter(Boolean);
    const traffic = new Map();
    for (const hop of DATA.hops) {
      if (!hopVisible(hop)) continue;
      traffic.set(hop.from, (traffic.get(hop.from) || 0) + hop.count);
      traffic.set(hop.to, (traffic.get(hop.to) || 0) + hop.count);
    }
    priority.sort((a, b) => (traffic.get(b.id) || 0) - (traffic.get(a.id) || 0));

    // Compact ring around the pin. Prefer start-anchor (text to the right of the
    // hub) so long names like "Pennsylvania" don't stretch west across states.
    const defaultOffsets = [
      [6, -4, 'start'], [6, 9, 'start'], [0, -10, 'start'], [0, 11, 'start'],
      [8, -8, 'start'], [8, 8, 'start'], [10, 2, 'start'],
      [-6, -4, 'end'], [-6, 9, 'end'], [-8, 8, 'end'], [-8, -8, 'end'], [-10, 2, 'end'],
    ];
    function labelBox(lx, ly, anchor, text) {
      const w = text.length * 4.4;
      return {
        x: anchor === 'end' ? lx - w - 1 : lx - 1,
        y: ly - 7,
        w: w + 2,
        h: 10,
      };
    }
    // Keep the label's text block from drifting into a neighboring state:
    // allow long names to extend east of the hub, but never more than ~14px west
    // or ~16px vertically away from the pin.
    function placementOk(box, hx, hy) {
      if (box.x + box.w < hx - 4) return false; // wholly west of hub
      if (box.x < hx - 14) return false; // reaches too far west
      if (box.y + box.h < hy - 16 || box.y > hy + 16) return false;
      return true;
    }
    for (const h of priority) {
      const [x, y] = project(h.lon, h.lat);
      const short = h.label.replace(/, (Sweden|Finland|England|Scotland|Ireland|France|Germany|ON|QC|MI|TX)$/, '');
      const pref = LABEL_PREFER[h.id];
      // Prefer start-anchor slots first (text to the east of the pin).
      const tryList = pref
        ? [[pref[0], pref[1], pref[2]], ...defaultOffsets]
        : defaultOffsets.slice();
      let chosen = null;
      let fallback = null;
      for (const [ox, oy, anchor] of tryList) {
        const lx = x + ox, ly = y + oy;
        const box = labelBox(lx, ly, anchor, short);
        if (!placementOk(box, x, y)) continue;
        if (!fallback) fallback = { lx, ly, box, anchor };
        const hit = placed.some((p) => !(box.x + box.w < p.x || p.x + p.w < box.x || box.y + box.h < p.y || p.y + p.h < box.y));
        if (!hit) { chosen = { lx, ly, box, anchor }; break; }
      }
      if (!chosen) {
        if (fallback) {
          chosen = fallback;
        } else {
          // Absolute last resort: short nudge east of the hub (start anchor).
          const lx = x + 6, ly = y - 4;
          chosen = { lx, ly, anchor: 'start', box: labelBox(lx, ly, 'start', short) };
        }
      }
      placed.push(chosen.box);
      labels.push({ hub: h, ...chosen, text: short });
    }
    return labels;
  }

  function confBadge(c) {
    const label = c === 'C' ? 'Confirmed' : c === 'P' ? 'Probable' : 'Unproven';
    return '<span class="mig-conf mig-conf-' + esc(c || 'U') + '">' + esc(label) + '</span>';
  }

  function renderLifeJourney() {
    const arcsG = els.gArcs;
    const hubsG = els.gHubs;
    arcsG.innerHTML = '';
    hubsG.innerHTML = '';
    const journey = DATA.journeys?.[state.personId];
    if (!journey) {
      els.inspector.innerHTML = '<h2>Person not found</h2><p class="empty">No life journey data for this person.</p>';
      renderLegend();
      return;
    }
    const allStops = journey.stops || [];
    const stops = state.showAll
      ? allStops
      : allStops.filter((s) => s.year == null || s.year <= state.year);
    const color = (SIDES.find((s) => s.key === journey.side) || SIDES[0]).color;
    const activeHubs = new Set(stops.map((s) => s.hub));

    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i], b = stops[i + 1];
      if (a.hub === b.hub) continue;
      const from = hubById.get(a.hub), to = hubById.get(b.hub);
      if (!from || !to) continue;
      const arc = arcPath(from, to, 1, LIFE_HUB_R);
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'arc-group life-arc');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', arc.d);
      path.setAttribute('class', 'arc');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '3.2');
      g.appendChild(path);
      g.insertAdjacentHTML('beforeend', arrowHead(arc.end[0], arc.end[1], arc.angle, color));
      arcsG.appendChild(g);
    }

    // Offset markers that share a hub so stacked life stops stay tappable.
    const hubCounts = new Map();
    const hubIndex = new Map();
    for (const stop of stops) hubCounts.set(stop.hub, (hubCounts.get(stop.hub) || 0) + 1);
    for (const stop of stops) {
      const h = hubById.get(stop.hub);
      if (!h) continue;
      const [bx, by] = project(h.lon, h.lat);
      const count = hubCounts.get(stop.hub) || 1;
      const idx = hubIndex.get(stop.hub) || 0;
      hubIndex.set(stop.hub, idx + 1);
      const spread = count > 1 ? 11 : 0;
      const angle = count > 1 ? (-Math.PI / 2) + (idx / count) * Math.PI * 2 : 0;
      const x = bx + Math.cos(angle) * spread;
      const y = by + Math.sin(angle) * spread;
      const hot = state.lifeStop === stop.n;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'life-stop' + (hot ? ' is-hot' : ''));
      g.style.cursor = 'pointer';
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', x.toFixed(2));
      c.setAttribute('cy', y.toFixed(2));
      c.setAttribute('r', hot ? '9' : '7.5');
      c.setAttribute('class', 'hub life-hub');
      c.setAttribute('fill', color);
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', x.toFixed(2));
      t.setAttribute('y', (y + 3.5).toFixed(2));
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('class', 'life-stop-num');
      t.setAttribute('fill', '#fff');
      t.setAttribute('font-size', '9');
      t.setAttribute('font-weight', '700');
      t.textContent = String(stop.n);
      g.appendChild(c);
      g.appendChild(t);
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        state.lifeStop = stop.n;
        showLifeStop(journey, stop);
        renderLifeJourney();
      });
      hubsG.appendChild(g);
    }

    const labels = placeLabels(activeHubs);
    for (const lab of labels) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', lab.lx.toFixed(1));
      t.setAttribute('y', lab.ly.toFixed(1));
      t.setAttribute('text-anchor', lab.anchor);
      t.setAttribute('class', 'hub-label');
      t.textContent = lab.text;
      hubsG.appendChild(t);
    }

    if (state.lifeStop) {
      const stop = stops.find((s) => s.n === state.lifeStop);
      if (stop) showLifeStop(journey, stop);
      else showLifeOverview(journey);
    } else {
      showLifeOverview(journey);
    }
    renderLegend();
  }

  function showLifeOverview(journey) {
    const stops = state.showAll
      ? (journey.stops || [])
      : (journey.stops || []).filter((s) => s.year == null || s.year <= state.year);
    let html = '<h2>' + esc(journey.name) + '</h2>';
    html += '<p class="empty">Numbered stops follow this person from place to place. Tap a stop for the story, date, confidence, and sources.'
      + (state.showAll ? '' : ' Showing stops up to ' + state.year + '.') + '</p>';
    html += '<ol class="mig-life-list">';
    for (const s of stops) {
      html += '<li><button type="button" class="mig-life-jump" data-stop="' + s.n + '">'
        + '<b>' + s.n + '. ' + esc(s.label) + '</b>'
        + '<span>' + esc([s.year, s.hubLabel].filter(Boolean).join(' · ')) + '</span>'
        + '</button></li>';
    }
    html += '</ol>';
    html += '<p><a href="/people/' + esc(journey.id) + '/">Open person page</a></p>';
    els.inspector.innerHTML = html;
    els.inspector.querySelectorAll('.mig-life-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lifeStop = +btn.dataset.stop;
        redraw();
      });
    });
  }

  function showLifeStop(journey, stop) {
    let html = '<h2>Stop ' + stop.n + ': ' + esc(stop.label) + '</h2>';
    html += '<p>' + confBadge(stop.confidence) + '</p>';
    html += '<p><b>' + esc(stop.hubLabel) + '</b></p>';
    if (stop.text) html += '<p class="empty">' + esc(stop.text) + '</p>';
    else if (stop.date || stop.year) html += '<p>' + esc(stop.date || String(stop.year)) + '</p>';
    if (stop.sources?.length) {
      html += '<p><b>Sources</b></p><ul>';
      for (const sid of stop.sources) {
        html += '<li><a href="/sources/#' + esc(sid) + '">' + esc(sid) + '</a></li>';
      }
      html += '</ul>';
    }
    html += '<p><button type="button" class="mig-btn" id="mig-life-back">All stops</button> '
      + '<a href="/people/' + esc(journey.id) + '/">Person page</a></p>';
    els.inspector.innerHTML = html;
    const back = document.getElementById('mig-life-back');
    if (back) back.addEventListener('click', () => { state.lifeStop = null; redraw(); });
  }

  function setPersonMode(personId, pushUrl) {
    state.personId = personId || null;
    state.lifeStop = null;
    state.story = null;
    state.selected = null;
    document.querySelectorAll('.mig-story').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    if (els.caption) els.caption.hidden = true;
    const sel = document.getElementById('mig-person');
    const clear = document.getElementById('mig-person-clear');
    if (sel) sel.value = state.personId || '';
    if (clear) clear.hidden = !state.personId;
    document.querySelector('.mig-stories')?.classList.toggle('is-disabled', !!state.personId);
    if (pushUrl !== false) {
      const url = new URL(location.href);
      if (state.personId) url.searchParams.set('person', state.personId);
      else url.searchParams.delete('person');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    redraw();
  }

  function renderArcsAndHubs() {
    if (state.personId) {
      renderLifeJourney();
      return;
    }
    const arcsG = els.gArcs;
    const hubsG = els.gHubs;
    arcsG.innerHTML = '';
    hubsG.innerHTML = '';

    const activeHubs = new Set();
    const visibleHops = DATA.hops.filter(hopVisible);

    // Dual arcs when both sides share a corridor in combined view
    for (const hop of visibleHops) {
      const people = filterPeople(hop.people);
      if (!people.length) continue;
      activeHubs.add(hop.from);
      activeHubs.add(hop.to);
      const from = hubById.get(hop.from);
      const to = hubById.get(hop.to);
      if (!from || !to) continue;

      const dim = isDimmed(hop) || !hopInStory(hop);
      const drawOne = (color, offsetSign, sidePeople) => {
        if (!sidePeople.length) return;
        const conf = bestConf(sidePeople);
        const width = strokeForCount(sidePeople.length);
        const dash = dashForConf(conf);
        const arc = arcPath(from, to, offsetSign);
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('data-hop', hop.id);
        g.setAttribute('class', 'arc-group' + (dim ? ' is-dim' : '') + (state.selected?.type === 'hop' && state.selected.id === hop.id ? ' is-hot' : ''));
        const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        hit.setAttribute('d', arc.d);
        hit.setAttribute('class', 'arc-hit');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', arc.d);
        path.setAttribute('class', 'arc' + (dim ? ' is-dim' : ''));
        path.setAttribute('stroke', color);
        path.setAttribute('stroke-width', String(width));
        if (dash) path.setAttribute('stroke-dasharray', dash);
        g.appendChild(hit);
        g.appendChild(path);
        g.insertAdjacentHTML('beforeend', arrowHead(arc.end[0], arc.end[1], arc.angle, color));
        g.addEventListener('mouseenter', (e) => onHopHover(hop, sidePeople, e));
        g.addEventListener('mousemove', (e) => moveTip(e));
        g.addEventListener('mouseleave', hideTip);
        g.addEventListener('click', (e) => { e.stopPropagation(); selectHop(hop); });
        arcsG.appendChild(g);
      };

      // One colour per ancestral side present after filters; the second side curves the other way.
      SIDES.forEach((side, i) => {
        if (state.side === 'combined' || state.side === side.key) drawOne(side.color, i ? -1 : 1, onSide(people, side));
      });
    }

    const labels = placeLabels(activeHubs);
    for (const id of activeHubs) {
      const h = hubById.get(id);
      if (!h) continue;
      const [x, y] = project(h.lon, h.lat);
      const dim = (state.story && !state.story.hubs.includes(id))
        || (state.selected?.type === 'hub' && state.selected.id !== id && !(
          // keep hubs on the selected hop bright
          false
        ));
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', x.toFixed(2));
      c.setAttribute('cy', y.toFixed(2));
      c.setAttribute('r', state.selected?.type === 'hub' && state.selected.id === id ? '5.5' : '3.6');
      c.setAttribute('class', 'hub' + (dim ? ' is-dim' : '') + (state.selected?.type === 'hub' && state.selected.id === id ? ' is-hot' : ''));
      c.setAttribute('data-hub', id);
      c.addEventListener('mouseenter', (e) => onHubHover(h, e));
      c.addEventListener('mousemove', (e) => moveTip(e));
      c.addEventListener('mouseleave', hideTip);
      c.addEventListener('click', (e) => { e.stopPropagation(); selectHub(h); });
      hubsG.appendChild(c);
    }
    for (const lab of labels) {
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', lab.lx.toFixed(1));
      t.setAttribute('y', lab.ly.toFixed(1));
      t.setAttribute('text-anchor', lab.anchor);
      t.setAttribute('class', 'hub-label' + (state.story && !state.story.hubs.includes(lab.hub.id) ? ' is-dim' : ''));
      t.textContent = lab.text;
      hubsG.appendChild(t);
    }
    renderLegend();
  }

  function isDimmed(hop) {
    if (state.selected?.type === 'hop') return state.selected.id !== hop.id;
    if (state.selected?.type === 'hub') {
      return hop.from !== state.selected.id && hop.to !== state.selected.id;
    }
    return false;
  }

  function renderLegend() {
    const g = els.gLegend;
    g.innerHTML = '';
    const x = 16, y = 16, w = 210, h = 88;
    g.innerHTML =
      '<rect class="legend-box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="6"/>'
      + '<text class="map-title" x="' + (x + 10) + '" y="' + (y + 18) + '">Family migrations</text>'
      + SIDES.map((side, i) => {
        const sx = x + 10 + i * 100;
        return '<line x1="' + sx + '" y1="' + (y + 32) + '" x2="' + (sx + 26) + '" y2="' + (y + 32) + '" stroke="' + esc(side.color) + '" stroke-width="3"/>'
          + '<text class="legend-text" x="' + (sx + 32) + '" y="' + (y + 35) + '">' + esc(side.name) + '\'s side</text>';
      }).join('')
      + '<line x1="' + (x + 10) + '" y1="' + (y + 50) + '" x2="' + (x + 36) + '" y2="' + (y + 50) + '" stroke="#445" stroke-width="2"/>'
      + '<text class="legend-text" x="' + (x + 42) + '" y="' + (y + 53) + '">Confirmed (C)</text>'
      + '<line x1="' + (x + 110) + '" y1="' + (y + 50) + '" x2="' + (x + 136) + '" y2="' + (y + 50) + '" stroke="#445" stroke-width="2" stroke-dasharray="5 4"/>'
      + '<text class="legend-text" x="' + (x + 142) + '" y="' + (y + 53) + '">Probable (P)</text>'
      + '<line x1="' + (x + 10) + '" y1="' + (y + 68) + '" x2="' + (x + 22) + '" y2="' + (y + 68) + '" stroke="#445" stroke-width="1.5"/>'
      + '<line x1="' + (x + 28) + '" y1="' + (y + 68) + '" x2="' + (x + 44) + '" y2="' + (y + 68) + '" stroke="#445" stroke-width="4"/>'
      + '<text class="legend-text" x="' + (x + 50) + '" y="' + (y + 71) + '">Thicker = more people on the route</text>';
  }

  // ----- tooltip / inspector -----
  function moveTip(e) {
    const tip = els.tooltip;
    if (tip.hidden) return;
    const wrap = els.mapWrap.getBoundingClientRect();
    tip.style.left = (e.clientX - wrap.left) + 'px';
    tip.style.top = (e.clientY - wrap.top) + 'px';
  }
  function hideTip() {
    els.tooltip.hidden = true;
  }
  function showTip(html, e) {
    els.tooltip.innerHTML = html;
    els.tooltip.hidden = false;
    if (e) moveTip(e);
  }

  function onHopHover(hop, people, e) {
    const from = hubById.get(hop.from);
    const to = hubById.get(hop.to);
    const years = people.map((p) => p.year).filter((y) => y != null);
    const span = years.length ? (Math.min(...years) + '–' + Math.max(...years)) : 'years unknown';
    showTip(
      '<strong>' + esc(from.label) + ' → ' + esc(to.label) + '</strong><br>'
      + people.length + ' people · ' + span,
      e
    );
  }
  function onHubHover(hub, e) {
    const related = DATA.hops.filter((h) => hopVisible(h) && (h.from === hub.id || h.to === hub.id));
    const n = related.reduce((s, h) => s + filterPeople(h.people).length, 0);
    showTip('<strong>' + esc(hub.label) + '</strong><br>' + related.length + ' routes · ' + n + ' people', e);
  }

  function selectHop(hop) {
    state.selected = { type: 'hop', id: hop.id };
    renderArcsAndHubs();
    const people = filterPeople(hop.people);
    const from = hubById.get(hop.from);
    const to = hubById.get(hop.to);
    renderInspector(
      from.label + ' → ' + to.label,
      people.length + ' people · confidence shown per person',
      people,
      true
    );
  }

  function selectHub(hub) {
    state.selected = { type: 'hub', id: hub.id };
    renderArcsAndHubs();
    const peopleMap = new Map();
    for (const hop of DATA.hops) {
      if (!hopVisible(hop)) continue;
      if (hop.from !== hub.id && hop.to !== hub.id) continue;
      for (const pe of filterPeople(hop.people)) {
        if (!peopleMap.has(pe.id)) peopleMap.set(pe.id, { ...pe, route: hop.from + '→' + hop.to });
      }
    }
    const people = [...peopleMap.values()].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.name.localeCompare(b.name));
    renderInspector(hub.label, people.length + ' people on routes touching this hub', people);
  }

  function personLi(pe) {
    return '<li><a href="/people/' + esc(pe.id) + '/">' + esc(pe.name) + '</a>'
      + ' <span class="conf conf-' + esc(pe.confidence) + '" title="' + esc(pe.confidence) + '">' + esc(pe.confidence) + '</span>'
      + (pe.year != null ? '<span class="year">~' + pe.year + '</span>' : '')
      + '</li>';
  }

  function renderInspector(title, meta, people, groupBySide) {
    let h = '<h2>' + esc(title) + '</h2><p class="meta">' + esc(meta) + '</p>';
    if (!people.length) {
      h += '<p class="empty">No people match the current filters.</p>';
    } else if (groupBySide && state.side === 'combined') {
      for (const side of SIDES) {
        const list = onSide(people, side);
        if (!list.length) continue;
        h += '<p class="meta" style="margin:.6em 0 .2em;font-weight:650;color:' + esc(side.color) + '">' + esc(side.name) + '\'s side (' + list.length + ')</p>';
        h += '<ul class="mig-people">' + list.map(personLi).join('') + '</ul>';
      }
    } else {
      h += '<ul class="mig-people">' + people.map(personLi).join('') + '</ul>';
    }
    els.inspector.innerHTML = h;
  }

  function clearSelection() {
    state.selected = null;
    renderArcsAndHubs();
    els.inspector.innerHTML = '<h2>Inspect a route</h2><p class="empty">Click an arrow or hub on the map to list the people who made that move. Hover for a quick summary.</p>';
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ----- pan / zoom -----
  function applyView() {
    const { x, y, k } = state.view;
    els.gWorld.setAttribute('transform', 'translate(' + x + ',' + y + ') scale(' + k + ')');
  }
  function zoomBy(factor, cx, cy) {
    const wrap = els.mapWrap.getBoundingClientRect();
    const px = cx == null ? wrap.width / 2 : cx;
    const py = cy == null ? wrap.height / 2 : cy;
    // Convert screen to svg coords roughly via viewBox
    const sx = (px / wrap.width) * VB.w;
    const sy = (py / wrap.height) * VB.h;
    const { x, y, k } = state.view;
    const nk = Math.min(8, Math.max(0.6, k * factor));
    state.view.x = sx - (sx - x) * (nk / k);
    state.view.y = sy - (sy - y) * (nk / k);
    state.view.k = nk;
    applyView();
    // Recompute arc cutoffs so the end gap stays a fixed screen distance.
    renderArcsAndHubs();
  }
  function resetView() {
    state.view = { x: 0, y: 0, k: 1 };
    applyView();
    renderArcsAndHubs();
  }
  function presetView(p) {
    // Fit preset bbox into viewBox via scale/translate of the world group
    // Base project already maps WORLD -> VB. Scale so p fills VB.
    const [x0, y1p] = project(p.lon0, p.lat0);
    const [x1, y0] = project(p.lon1, p.lat1);
    const bw = x1 - x0, bh = y1p - y0;
    const k = Math.min((VB.w - 40) / bw, (VB.h - 40) / bh);
    state.view.k = k;
    state.view.x = (VB.w - (x0 + x1) * k) / 2;
    state.view.y = (VB.h - (y0 + y1p) * k) / 2;
    applyView();
    renderArcsAndHubs();
  }

  function wirePanZoom() {
    const wrap = els.mapWrap;
    let dragging = false, lx = 0, ly = 0;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.arc-hit, .hub, .mig-toolbar')) return;
      dragging = true;
      lx = e.clientX; ly = e.clientY;
      wrap.classList.add('is-panning');
      wrap.setPointerCapture(e.pointerId);
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const wrapR = wrap.getBoundingClientRect();
      const dx = (e.clientX - lx) * (VB.w / wrapR.width);
      const dy = (e.clientY - ly) * (VB.h / wrapR.height);
      state.view.x += dx; state.view.y += dy;
      lx = e.clientX; ly = e.clientY;
      applyView();
    });
    wrap.addEventListener('pointerup', () => { dragging = false; wrap.classList.remove('is-panning'); });
    wrap.addEventListener('pointercancel', () => { dragging = false; wrap.classList.remove('is-panning'); });
    wrap.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const r = wrap.getBoundingClientRect();
      zoomBy(factor, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    document.getElementById('mig-zin').addEventListener('click', () => zoomBy(1.25));
    document.getElementById('mig-zout').addEventListener('click', () => zoomBy(1 / 1.25));
    document.getElementById('mig-zreset').addEventListener('click', resetView);
    document.getElementById('mig-preset-all').addEventListener('click', () => presetView(WORLD));
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => presetView(DATA.views[+btn.dataset.view]));
    });
    els.svg.addEventListener('click', () => clearSelection());
  }

  // ----- controls -----
  function syncYearUi() {
    els.yearRange.disabled = state.showAll;
    els.play.disabled = state.showAll;
    els.yearOut.textContent = state.showAll ? 'all years' : String(state.year);
    if (state.showAll) stopPlay();
    document.querySelectorAll('.mig-era').forEach((btn) => {
      const era = btn.dataset.era;
      const on = era === 'all' ? state.showAll : (!state.showAll && String(state.year) === era);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    updateAliveReadout();
  }

  function setYear(year, { all = false } = {}) {
    if (all) {
      state.showAll = true;
      if (els.showAll) els.showAll.checked = true;
    } else {
      state.showAll = false;
      if (els.showAll) els.showAll.checked = false;
      state.year = year;
      if (els.yearRange) els.yearRange.value = String(year);
    }
    redraw();
  }

  function redraw() {
    syncYearUi();
    renderArcsAndHubs();
    if (state.selected?.type === 'hop') {
      const hop = DATA.hops.find((h) => h.id === state.selected.id);
      if (hop && hopVisible(hop)) selectHop(hop);
      else clearSelection();
    } else if (state.selected?.type === 'hub') {
      const hub = hubById.get(state.selected.id);
      if (hub) selectHub(hub);
      else clearSelection();
    }
  }

  function stopPlay() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; }
    els.play.textContent = 'Play';
    els.play.setAttribute('aria-pressed', 'false');
  }

  function startPlay() {
    if (state.showAll) return;
    stopPlay();
    els.play.textContent = 'Pause';
    els.play.setAttribute('aria-pressed', 'true');
    const min = DATA.yearRange.min;
    const max = DATA.yearRange.max;
    if (state.year >= max) state.year = min;
    playTimer = setInterval(() => {
      state.year = Math.min(max, state.year + 2);
      els.yearRange.value = String(state.year);
      redraw();
      if (state.year >= max) stopPlay();
    }, 120);
  }

  function wireControls() {
    document.querySelectorAll('.mig-side-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.side = btn.dataset.side;
        document.querySelectorAll('.mig-side-tab').forEach((b) => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
        redraw();
      });
    });
    const personSel = document.getElementById('mig-person');
    const personClear = document.getElementById('mig-person-clear');
    if (personSel) {
      personSel.addEventListener('change', () => setPersonMode(personSel.value || null));
    }
    if (personClear) {
      personClear.addEventListener('click', () => setPersonMode(null));
    }
    els.showAll.addEventListener('change', () => {
      state.showAll = els.showAll.checked;
      if (!state.showAll) state.year = +els.yearRange.value;
      redraw();
    });
    els.yearRange.addEventListener('input', () => {
      state.year = +els.yearRange.value;
      if (state.showAll) {
        state.showAll = false;
        els.showAll.checked = false;
      }
      redraw();
    });
    els.includeU.addEventListener('change', () => {
      state.includeU = els.includeU.checked;
      redraw();
    });
    els.play.addEventListener('click', () => {
      if (playTimer) stopPlay();
      else startPlay();
    });
    document.querySelectorAll('.mig-era').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.era === 'all') setYear(state.year, { all: true });
        else setYear(+btn.dataset.era);
      });
    });
    document.querySelectorAll('.mig-story').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.story;
        const story = DATA.stories.find((s) => s.id === id);
        if (state.story?.id === id) {
          state.story = null;
          btn.setAttribute('aria-pressed', 'false');
          els.caption.hidden = true;
        } else {
          state.story = story;
          state.selected = null;
          document.querySelectorAll('.mig-story').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
          els.caption.hidden = false;
          els.caption.textContent = story.caption;
          els.inspector.innerHTML = '<h2>' + esc(story.label) + '</h2><p class="empty">' + esc(story.caption) + '</p><p class="empty">Click a highlighted route for the people on that hop.</p>';
        }
        redraw();
      });
    });
    document.getElementById('mig-print').addEventListener('click', () => window.print());
    document.getElementById('mig-download').addEventListener('click', downloadSvg);

    // Print / Save PDF always shows the full Combined + Show all atlas view.
    let printRestore = null;
    window.addEventListener('beforeprint', () => {
      printRestore = {
        side: state.side,
        showAll: state.showAll,
        year: state.year,
        includeU: state.includeU,
        story: state.story,
        selected: state.selected,
        view: { ...state.view },
      };
      state.side = 'combined';
      state.showAll = true;
      state.story = null;
      state.selected = null;
      document.querySelectorAll('.mig-side-tab').forEach((b) => {
        b.setAttribute('aria-selected', b.dataset.side === 'combined' ? 'true' : 'false');
      });
      document.querySelectorAll('.mig-story').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      if (els.caption) els.caption.hidden = true;
      if (els.showAll) els.showAll.checked = true;
      resetView();
      redraw();
    });
    window.addEventListener('afterprint', () => {
      if (!printRestore) return;
      state.side = printRestore.side;
      state.showAll = printRestore.showAll;
      state.year = printRestore.year;
      state.includeU = printRestore.includeU;
      state.story = printRestore.story;
      state.selected = printRestore.selected;
      state.view = printRestore.view;
      document.querySelectorAll('.mig-side-tab').forEach((b) => {
        b.setAttribute('aria-selected', b.dataset.side === state.side ? 'true' : 'false');
      });
      if (els.showAll) els.showAll.checked = state.showAll;
      applyView();
      redraw();
      printRestore = null;
    });
  }

  function downloadSvg() {
    // Serialize current SVG with inline styles for print shops
    const clone = els.svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = [
      '.land{fill:#f4f1ea;stroke:none}',
      '.lake{fill:#c5d8e8;stroke:#9eb6c9;stroke-width:0.35}',
      '.country{fill:none;stroke:#8fa0ae;stroke-width:0.4}',
      '.admin1{fill:none;stroke:#8f9eab;stroke-width:0.35;opacity:.95}',
      '.hub{fill:#22303f;stroke:#fff;stroke-width:1.2}',
      '.hub-label{font-family:Georgia,serif;font-size:8.5px;fill:#3a4550;paint-order:stroke;stroke:#f7f4ec;stroke-width:3px;stroke-linejoin:round}',
      '.arc{fill:none;stroke-linecap:round}',
      '.legend-box{fill:#fff;stroke:#d9d4c7;stroke-width:1}',
      '.legend-text{font-family:system-ui,sans-serif;font-size:10px;fill:#3a4550}',
      '.map-title{font-family:Georgia,serif;font-size:14px;font-weight:700;fill:#22303f}',
      '.is-dim{opacity:.15}',
    ].join('');
    clone.insertBefore(style, clone.firstChild);
    // Remove hit areas
    clone.querySelectorAll('.arc-hit').forEach((n) => n.remove());
    const blob = new Blob([clone.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = DATA.fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ----- init -----
  async function init() {
    const svg = els.svg;
    svg.setAttribute('viewBox', '0 0 ' + VB.w + ' ' + VB.h);
    // No rectangular clipPath on the basemap — that cut a hard lat/lon frame
    // through Greenland/Canada/Finland. Clip-edge chords are already stripped
    // from stroked layers in prepare-maps, and .land has stroke:none.
    els.gWorld = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    els.gWorld.setAttribute('id', 'mig-world');
    els.gLand = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    els.gLand.setAttribute('class', 'basemap');
    els.gArcs = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    els.gArcs.setAttribute('class', 'arcs');
    els.gHubs = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    els.gHubs.setAttribute('class', 'hubs');
    els.gLegend = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    els.gLegend.setAttribute('class', 'svg-legend');
    els.gWorld.appendChild(els.gLand);
    els.gWorld.appendChild(els.gArcs);
    els.gWorld.appendChild(els.gHubs);
    svg.appendChild(els.gWorld);
    svg.appendChild(els.gLegend);

    els.yearRange.min = String(DATA.yearRange.min);
    els.yearRange.max = String(DATA.yearRange.max);
    els.yearRange.value = String(DATA.yearRange.max);
    state.year = DATA.yearRange.max;

    await loadBasemap();
    wireControls();
    wirePanZoom();
    window.addEventListener('resize', () => { renderArcsAndHubs(); });
    clearSelection();
    const params = new URLSearchParams(location.search);
    const personParam = params.get('person');
    if (personParam && DATA.journeys?.[personParam]) {
      setPersonMode(personParam, false);
    } else {
      redraw();
    }
  }

  init().catch((err) => {
    console.error(err);
    els.inspector.innerHTML = '<h2>Map error</h2><p class="empty">Could not load the basemap. Try refreshing.</p>';
  });
})();
