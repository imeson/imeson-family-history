#!/usr/bin/env node
/**
 * Offline-first basemap prep for /migrations/.
 *
 * Downloads Natural Earth / world-atlas / us-atlas sources, clips them to the
 * family footprint, lightly simplifies, and writes GeoJSON into static/maps/.
 * Run only when regenerating map assets — `npm run build` / `npm run check`
 * never hit the network; they consume the committed files in static/maps/.
 *
 * Usage: node scripts/prepare-maps.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'static', 'maps');
const CACHE = join(ROOT, '.cache', 'natural-earth');

// Clip window — intentionally larger than the Migrations WORLD viewport
// (lon -128..52, lat 23..67) so clip-rectangle chords fall outside the visible map.
const BBOX = { lon0: -140, lon1: 65, lat0: 14, lat1: 75 };

const SOURCES = {
  land: {
    url: 'https://cdn.jsdelivr.net/npm/world-atlas@2/land-50m.json',
    file: 'land-50m.json',
  },
  countries: {
    url: 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json',
    file: 'countries-50m.json',
  },
  states: {
    url: 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json',
    file: 'states-10m.json',
  },
  admin1: {
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_1_states_provinces.geojson',
    file: 'ne_50m_admin_1_states_provinces.geojson',
  },
  lakes: {
    url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_lakes.geojson',
    file: 'ne_50m_lakes.geojson',
  },
};

async function ensureSource(key) {
  mkdirSync(CACHE, { recursive: true });
  const src = SOURCES[key];
  const path = join(CACHE, src.file);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // fall through
  }
  console.log('fetching', src.url);
  const res = await fetch(src.url);
  if (!res.ok) throw new Error('Failed to fetch ' + src.url + ': ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path, buf);
  return JSON.parse(buf.toString('utf8'));
}

function pointInBBox(lon, lat, pad = 0) {
  return (
    lon >= BBOX.lon0 - pad &&
    lon <= BBOX.lon1 + pad &&
    lat >= BBOX.lat0 - pad &&
    lat <= BBOX.lat1 + pad
  );
}

function ringBBox(ring) {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { minLon, maxLon, minLat, maxLat };
}

function bboxOverlaps(b, pad = 2) {
  return !(
    b.maxLon < BBOX.lon0 - pad ||
    b.minLon > BBOX.lon1 + pad ||
    b.maxLat < BBOX.lat0 - pad ||
    b.minLat > BBOX.lat1 + pad
  );
}

function geomOverlaps(geom) {
  if (!geom) return false;
  if (geom.type === 'Polygon') {
    return bboxOverlaps(ringBBox(geom.coordinates[0]));
  }
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.some((poly) => bboxOverlaps(ringBBox(poly[0])));
  }
  return false;
}

/** Clip a ring to the bbox by inserting edge intersections (Sutherland–Hodgman). */
function clipRing(ring) {
  const edges = [
    (p) => p[0] >= BBOX.lon0,
    (p) => p[0] <= BBOX.lon1,
    (p) => p[1] >= BBOX.lat0,
    (p) => p[1] <= BBOX.lat1,
  ];
  const intersect = (a, b, edgeIdx) => {
    const [x1, y1] = a;
    const [x2, y2] = b;
    if (edgeIdx === 0) {
      const t = (BBOX.lon0 - x1) / (x2 - x1 || 1e-12);
      return [BBOX.lon0, y1 + t * (y2 - y1)];
    }
    if (edgeIdx === 1) {
      const t = (BBOX.lon1 - x1) / (x2 - x1 || 1e-12);
      return [BBOX.lon1, y1 + t * (y2 - y1)];
    }
    if (edgeIdx === 2) {
      const t = (BBOX.lat0 - y1) / (y2 - y1 || 1e-12);
      return [x1 + t * (x2 - x1), BBOX.lat0];
    }
    const t = (BBOX.lat1 - y1) / (y2 - y1 || 1e-12);
    return [x1 + t * (x2 - x1), BBOX.lat1];
  };

  let output = ring.slice();
  if (output.length > 1) {
    const a = output[0], b = output[output.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) output.push(a);
  }
  for (let e = 0; e < 4; e++) {
    const input = output;
    output = [];
    if (!input.length) break;
    let prev = input[input.length - 1];
    for (const cur of input) {
      const curIn = edges[e](cur);
      const prevIn = edges[e](prev);
      if (curIn) {
        if (!prevIn) output.push(intersect(prev, cur, e));
        output.push(cur);
      } else if (prevIn) {
        output.push(intersect(prev, cur, e));
      }
      prev = cur;
    }
  }
  if (output.length && (output[0][0] !== output[output.length - 1][0] || output[0][1] !== output[output.length - 1][1])) {
    output.push(output[0]);
  }
  return output.length >= 4 ? output : null;
}

/** Douglas–Peucker simplification. tol in degrees. */
function simplifyRing(ring, tol) {
  if (!ring || ring.length < 5) return ring;
  const closed =
    ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring.slice();
  if (pts.length < 3) return ring;

  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const tol2 = tol * tol;
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const [x0, y0] = pts[i0];
    const [x1, y1] = pts[i1];
    const dx = x1 - x0, dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1e-18;
    let maxD = -1, maxI = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const [x, y] = pts[i];
      const t = ((x - x0) * dx + (y - y0) * dy) / len2;
      const px = x0 + t * dx, py = y0 + t * dy;
      const d = (x - px) * (x - px) + (y - py) * (y - py);
      if (d > maxD) { maxD = d; maxI = i; }
    }
    if (maxD > tol2 && maxI >= 0) {
      keep[maxI] = 1;
      stack.push([i0, maxI], [maxI, i1]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  if (closed) out.push(out[0]);
  return out.length >= 4 ? out : ring;
}

function roundCoord(n) {
  return Math.round(n * 1e4) / 1e4;
}

/**
 * Drop consecutive vertices that lie on the same clip-rectangle edge so
 * country/admin strokes don't draw a visible bounding box.
 */
function stripClipEdgeRuns(ring) {
  if (!ring || ring.length < 4) return ring;
  const eps = 1e-4;
  const onEdge = ([lon, lat]) => {
    if (Math.abs(lon - BBOX.lon0) < eps) return 'w';
    if (Math.abs(lon - BBOX.lon1) < eps) return 'e';
    if (Math.abs(lat - BBOX.lat0) < eps) return 's';
    if (Math.abs(lat - BBOX.lat1) < eps) return 'n';
    return null;
  };
  const closed =
    ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  const pts = closed ? ring.slice(0, -1) : ring.slice();
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const e0 = onEdge(prev);
    const e1 = onEdge(cur);
    const e2 = onEdge(next);
    // Interior point of a clip-edge run: skip it.
    if (e1 && e1 === e0 && e1 === e2) continue;
    out.push(cur);
  }
  if (out.length < 3) return ring;
  if (closed) out.push(out[0]);
  return out;
}

function processRing(ring, tol, { stripClipEdges = false } = {}) {
  const clipped = clipRing(ring);
  if (!clipped) return null;
  let simplified = simplifyRing(clipped, tol);
  if (stripClipEdges) simplified = stripClipEdgeRuns(simplified);
  return simplified.map(([lon, lat]) => [roundCoord(lon), roundCoord(lat)]);
}

function processGeom(geom, tol, opts = {}) {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    const rings = [];
    for (const ring of geom.coordinates) {
      const r = processRing(ring, tol, opts);
      if (r) rings.push(r);
    }
    if (!rings.length) return null;
    return { type: 'Polygon', coordinates: rings };
  }
  if (geom.type === 'MultiPolygon') {
    const polys = [];
    for (const poly of geom.coordinates) {
      const rings = [];
      for (const ring of poly) {
        const r = processRing(ring, tol, opts);
        if (r) rings.push(r);
      }
      if (rings.length) polys.push(rings);
    }
    if (!polys.length) return null;
    if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
    return { type: 'MultiPolygon', coordinates: polys };
  }
  return null;
}

function countVerts(geom) {
  if (!geom) return 0;
  const walk = (c) => (typeof c[0] === 'number' ? 1 : c.reduce((s, x) => s + walk(x), 0));
  return walk(geom.coordinates);
}

function writeGeoJSON(name, features) {
  const fc = { type: 'FeatureCollection', features };
  const text = JSON.stringify(fc);
  writeFileSync(join(OUT, name), text);
  const verts = features.reduce((s, f) => s + countVerts(f.geometry), 0);
  console.log('wrote', name, 'features=' + features.length, 'verts=' + verts, 'bytes=' + text.length);
}

function propsKeep(p, keys) {
  const out = {};
  for (const k of keys) if (p[k] != null) out[k] = p[k];
  return out;
}

async function main() {
  mkdirSync(OUT, { recursive: true });

  // Prefer local /tmp cache from a prior download when present (dev convenience).
  async function load(key) {
    const alt = {
      land: '/tmp/ne-maps/land-50m.json',
      countries: '/tmp/ne-maps/countries-50m.json',
      states: '/tmp/ne-maps/states-10m.json',
      admin1: '/tmp/ne-maps/ne_50m_admin_1.geojson',
      lakes: '/tmp/ne-maps/ne_50m_lakes.geojson',
    }[key];
    if (alt) {
      try { return JSON.parse(readFileSync(alt, 'utf8')); } catch { /* fall through */ }
    }
    return ensureSource(key);
  }

  const landTopo = await load('land');
  const countriesTopo = await load('countries');
  const statesTopo = await load('states');
  const admin1All = await load('admin1');
  const lakesAll = await load('lakes');

  // --- land ---
  const landFeat = feature(landTopo, landTopo.objects.land);
  const landGeoms = landFeat.type === 'FeatureCollection'
    ? landFeat.features.map((f) => f.geometry)
    : [landFeat.geometry];
  const landFeatures = [];
  for (const g of landGeoms) {
    if (!geomOverlaps(g)) continue;
    // Keep coastlines recognizable (UK, Italy, Scandinavia, NA) without ballooning size.
    const pg = processGeom(g, 0.02);
    if (pg) landFeatures.push({ type: 'Feature', properties: {}, geometry: pg });
  }
  writeGeoJSON('land.geojson', landFeatures);

  // --- countries (outlines via filled polygons; CSS strokes them) ---
  const countriesFc = feature(countriesTopo, countriesTopo.objects.countries);
  const countryFeatures = [];
  for (const f of countriesFc.features) {
    if (!geomOverlaps(f.geometry)) continue;
    const pg = processGeom(f.geometry, 0.025, { stripClipEdges: true });
    if (!pg) continue;
    countryFeatures.push({
      type: 'Feature',
      properties: propsKeep(f.properties, ['name']),
      geometry: pg,
    });
  }
  writeGeoJSON('countries.geojson', countryFeatures);

  // --- admin1: US states (10m atlas) + Canadian provinces (NE 50m) ---
  const statesFc = feature(statesTopo, statesTopo.objects.states);
  const adminFeatures = [];
  for (const f of statesFc.features) {
    if (!geomOverlaps(f.geometry)) continue;
    // Keep Michigan / Texas / Great Lakes states as crisp as practical.
    const name = f.properties.name || '';
    const tol = /Michigan|Wisconsin|Minnesota|Illinois|Indiana|Ohio|Pennsylvania|New York|Texas|Florida|California|Washington|Georgia|Alabama|North Dakota|South Dakota/.test(name)
      ? 0.008
      : 0.018;
    const pg = processGeom(f.geometry, tol, { stripClipEdges: true });
    if (!pg) continue;
    adminFeatures.push({
      type: 'Feature',
      properties: { name, admin: 'United States of America' },
      geometry: pg,
    });
  }
  for (const f of admin1All.features) {
    if (f.properties.admin !== 'Canada') continue;
    if (!geomOverlaps(f.geometry)) continue;
    const name = f.properties.name || f.properties.name_en || '';
    const tol = /Ontario|Québec|Quebec|Manitoba|Saskatchewan/.test(name) ? 0.015 : 0.04;
    const pg = processGeom(f.geometry, tol, { stripClipEdges: true });
    if (!pg) continue;
    adminFeatures.push({
      type: 'Feature',
      properties: { name, admin: 'Canada' },
      geometry: pg,
    });
  }
  writeGeoJSON('admin1.geojson', adminFeatures);

  // --- lakes (Great Lakes + other major lakes in footprint) ---
  const lakeFeatures = [];
  const prefer = /Huron|Superior|Michigan|Erie|Ontario|St\.?\s*Clair|Winnipeg|Great Slave|Great Bear|Nipigon|Simcoe|Champlain|Geneva|Constance|Onega|Ladoga|Vänern|Vättern|Saimaa|Oulujärvi|Inari|Ladoga|Caspian/i;
  for (const f of lakesAll.features) {
    if (!geomOverlaps(f.geometry)) continue;
    const name = f.properties.name || '';
    const scalerank = f.properties.scalerank ?? 99;
    // Keep notable / large lakes; always keep named Great Lakes region water
    if (scalerank > 2 && !prefer.test(name)) continue;
    const tol = /Huron|Superior|Michigan|Erie|Ontario|St\.?\s*Clair/i.test(name) ? 0.008 : (prefer.test(name) ? 0.015 : 0.04);
    const pg = processGeom(f.geometry, tol);
    if (!pg) continue;
    lakeFeatures.push({
      type: 'Feature',
      properties: { name },
      geometry: pg,
    });
  }
  writeGeoJSON('lakes.geojson', lakeFeatures);

  writeFileSync(
    join(OUT, 'ATTRIBUTION.txt'),
    [
      'Basemap polygons are derived from Natural Earth (public domain):',
      'https://www.naturalearthdata.com/',
      '',
      'Processed layers in this directory:',
      '- land.geojson / countries.geojson — world-atlas 50m (Natural Earth)',
      '- admin1.geojson — us-atlas 10m US states + Natural Earth 50m Canadian provinces',
      '- lakes.geojson — Natural Earth 50m lakes (Great Lakes and other major lakes)',
      '',
      'Clipped to lon [-140, 65], lat [14, 75] (outside the visible viewport) and',
      'lightly simplified for the Migrations map. Regenerate with:',
      '  npm run prepare-maps',
      '',
    ].join('\n')
  );
  console.log('done — map assets are ready for a network-free npm run build');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
