// Migrations map: place hubs, hop derivation, and validation.
// Living people are omitted entirely. Confidence C/P/U follows CONTRIBUTING.md.
// Side colours use direct-ancestor sets only (not Insights' collateral collectSide).

const CONF_RANK = { C: 3, P: 2, U: 1 };

/** Direct ancestors of rootId, including the root (root = generation 0). */
export function collectAncestors(people, rootId) {
  const set = new Set();
  function walk(id) {
    if (!id || !people.has(id) || set.has(id)) return;
    set.add(id);
    const p = people.get(id);
    walk(p.parents?.father);
    walk(p.parents?.mother);
  }
  if (people.has(rootId)) walk(rootId);
  return set;
}
export const weakerConf = (a, b) => {
  if (!a) return b || 'U';
  if (!b) return a || 'U';
  return CONF_RANK[a] <= CONF_RANK[b] ? a : b;
};

const yearOf = (d) => {
  const m = String(d ?? '').match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? +m[1] : null;
};

/** Compile exclude / hub match entries into test functions. */
function compilePattern(raw) {
  const s = String(raw || '').trim();
  if (!s) return () => false;
  const reWrap = s.match(/^\/(.+)\/([a-z]*)$/i);
  if (reWrap) {
    try {
      const re = new RegExp(reWrap[1], reWrap[2].includes('i') ? reWrap[2] : reWrap[2] + 'i');
      return (place) => re.test(place);
    } catch {
      return () => false;
    }
  }
  const needle = s.toLowerCase();
  return (place) => place.toLowerCase().includes(needle);
}

/**
 * Load places.yaml into a lookup. Returns { hubs, exclude, resolvePlace }.
 */
export function loadPlaces(doc) {
  const hubs = Array.isArray(doc?.hubs) ? doc.hubs : [];
  const excludeRaw = Array.isArray(doc?.exclude) ? doc.exclude : [];
  const exclude = excludeRaw.map(compilePattern);
  const compiled = hubs.map((h) => ({
    hub: {
      id: h.id,
      label: h.label,
      region: h.region || '',
      lat: +h.lat,
      lon: +h.lon,
    },
    tests: (h.match || []).map(compilePattern),
  }));

  function resolvePlace(place) {
    if (!place || typeof place !== 'string') return null;
    const p = place.trim();
    if (!p) return null;
    for (const test of exclude) if (test(p)) return null;
    for (const { hub, tests } of compiled) {
      for (const test of tests) if (test(p)) return hub.id;
    }
    return null;
  }

  return {
    hubs: hubs.map((h) => ({
      id: h.id,
      label: h.label,
      region: h.region || '',
      lat: +h.lat,
      lon: +h.lon,
      match: h.match || [],
    })),
    exclude: excludeRaw,
    resolvePlace,
  };
}

/**
 * Validate places.yaml structure. Pushes to errors / warnings.
 * Also warns about unmapped non-living place strings (does not fail the build).
 */
export function validatePlaces(doc, people, errors, warnings) {
  if (!doc || typeof doc !== 'object') {
    errors.push('places.yaml: missing or invalid document');
    return null;
  }
  if (!Array.isArray(doc.hubs) || !doc.hubs.length) {
    errors.push('places.yaml: hubs must be a non-empty list');
    return null;
  }
  const ids = new Set();
  for (let i = 0; i < doc.hubs.length; i++) {
    const h = doc.hubs[i] || {};
    const where = 'places.yaml hubs[' + i + ']' + (h.id ? ' (' + h.id + ')' : '');
    if (!h.id || typeof h.id !== 'string') errors.push(where + ': missing id');
    else if (ids.has(h.id)) errors.push(where + ': duplicate id "' + h.id + '"');
    else ids.add(h.id);
    if (!h.label || typeof h.label !== 'string') errors.push(where + ': missing label');
    if (!h.region || typeof h.region !== 'string') errors.push(where + ': missing region');
    if (typeof h.lat !== 'number' || !Number.isFinite(h.lat) || h.lat < -90 || h.lat > 90) {
      errors.push(where + ': lat must be a number between -90 and 90');
    }
    if (typeof h.lon !== 'number' || !Number.isFinite(h.lon) || h.lon < -180 || h.lon > 180) {
      errors.push(where + ': lon must be a number between -180 and 180');
    }
    if (!Array.isArray(h.match) || !h.match.length) {
      errors.push(where + ': match must be a non-empty list of patterns');
    } else {
      for (const m of h.match) {
        if (typeof m !== 'string' || !m.trim()) {
          errors.push(where + ': match entries must be non-empty strings');
          continue;
        }
        const reWrap = m.trim().match(/^\/(.+)\/([a-z]*)$/i);
        if (reWrap) {
          try { new RegExp(reWrap[1], reWrap[2] || 'i'); }
          catch (e) { errors.push(where + ': invalid regex match "' + m + '": ' + e.message); }
        }
      }
    }
  }
  if (Array.isArray(doc.exclude)) {
    for (let i = 0; i < doc.exclude.length; i++) {
      const m = doc.exclude[i];
      if (typeof m !== 'string' || !m.trim()) {
        errors.push('places.yaml exclude[' + i + ']: must be a non-empty string');
        continue;
      }
      const reWrap = m.trim().match(/^\/(.+)\/([a-z]*)$/i);
      if (reWrap) {
        try { new RegExp(reWrap[1], reWrap[2] || 'i'); }
        catch (e) { errors.push('places.yaml exclude[' + i + ']: invalid regex: ' + e.message); }
      }
    }
  }

  const places = loadPlaces(doc);
  const unmapped = new Map(); // place -> count
  const mapped = new Map(); // place -> hubId
  const excluded = new Map();
  function notePlace(place) {
    if (!place || typeof place !== 'string') return;
    const p = place.trim();
    if (!p) return;
    // Check exclude first for reporting
    let isEx = false;
    for (const raw of doc.exclude || []) {
      const test = compilePattern(raw);
      if (test(p)) { isEx = true; break; }
    }
    if (isEx) {
      excluded.set(p, (excluded.get(p) || 0) + 1);
      return;
    }
    const hubId = places.resolvePlace(p);
    if (hubId) mapped.set(p, hubId);
    else unmapped.set(p, (unmapped.get(p) || 0) + 1);
  }
  for (const p of people.values()) {
    if (p.living) continue;
    for (const k of ['birth', 'death', 'burial']) notePlace(p[k]?.place);
    for (const s of p.spouses || []) notePlace(s.marriage?.place);
  }
  const unmappedList = [...unmapped.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (unmappedList.length) {
    const sample = unmappedList.slice(0, 12).map(([pl, n]) => pl + ' (' + n + ')').join('; ');
    warnings.push(
      'places.yaml: ' + unmappedList.length + ' distinct non-living place string(s) are unmapped'
      + (unmappedList.length > 12 ? ' (showing top 12)' : '') + ': ' + sample
    );
  }
  const n = places.hubs.length;
  if (n < 35 || n > 55) {
    warnings.push('places.yaml: ' + n + ' hubs (expected about 35–55)');
  }
  return { places, unmapped: unmappedList, mappedCount: mapped.size, excludedCount: excluded.size };
}

function immigrationInfo(p) {
  for (const f of p.facts || []) {
    if (!/immigration/i.test(f.type || '')) continue;
    const text = String(f.text || '');
    const years = [...text.matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)].map((m) => +m[1]);
    const year = years.length ? Math.min(...years) : null;
    return { year, confidence: f.confidence || 'U', text };
  }
  return null;
}

function estimateLifetimeYear(p, imm) {
  if (imm?.year) return imm.year;
  const b = yearOf(p.birth?.date);
  const d = yearOf(p.death?.date);
  if (b && d && d >= b) return Math.round((b + d) / 2);
  if (b) return b + 25;
  if (d) return d - 5;
  return null;
}

/**
 * Derive migration hops for non-living people.
 * Returns { hubs, hops, peopleById, sides, yearRange, stories }.
 */
export function computeMigrations(people, placesApi, config) {
  const { resolvePlace, hubs } = placesApi;
  const hubById = new Map(hubs.map((h) => [h.id, h]));

  const blakeRoot = config.rootPerson;
  const katieRoot = (config.trees || []).find((t) => t.root)?.root || 'katie-imeson';
  // Ancestor-only: Blake's vs Katie's ancestral lines (no collaterals / in-law spill).
  const blakeSide = collectAncestors(people, blakeRoot);
  const katieSide = collectAncestors(people, katieRoot);

  function sideOf(id) {
    const b = blakeSide.has(id);
    const k = katieSide.has(id);
    if (b && k) return 'both';
    if (b) return 'blake';
    if (k) return 'katie';
    return 'neither';
  }

  const peopleMeta = {};
  for (const p of people.values()) {
    if (p.living) continue;
    const birthHub = resolvePlace(p.birth?.place);
    const deathHub = resolvePlace(p.death?.place) || resolvePlace(p.burial?.place);
    peopleMeta[p.id] = {
      id: p.id,
      name: p.name,
      side: sideOf(p.id),
      birthHub,
      deathHub,
      birthYear: yearOf(p.birth?.date),
      deathYear: yearOf(p.death?.date),
      living: false,
    };
  }

  // Aggregate key: from|to|side bucket — we'll keep people list and pick best conf
  // Actually we want one hop per (from, to) with people from both sides listed,
  // and side coloring based on which sides are present. Better: one hop record
  // per (from, to) containing people entries each with side/year/conf.
  const hopMap = new Map(); // key from->to

  function addPersonHop({ from, to, personId, year, confidence, kind, note }) {
    if (!from || !to || from === to) return;
    if (!hubById.has(from) || !hubById.has(to)) return;
    const p = people.get(personId);
    if (!p || p.living) return;
    const side = sideOf(personId);
    // Map colours are ancestral lines only — skip collaterals / unrelated.
    if (side === 'neither') return;
    const key = from + '->' + to;
    let hop = hopMap.get(key);
    if (!hop) {
      hop = { id: key, from, to, people: [] };
      hopMap.set(key, hop);
    }
    // Deduplicate same person on same hop (prefer stronger conf / known year)
    const existing = hop.people.find((x) => x.id === personId);
    const entry = {
      id: personId,
      name: p.name,
      year: year ?? null,
      confidence: confidence || 'U',
      kind,
      side,
      note: note || null,
    };
    if (existing) {
      const betterConf = CONF_RANK[entry.confidence] > CONF_RANK[existing.confidence];
      const betterYear = entry.year != null && existing.year == null;
      if (betterConf || betterYear) {
        if (betterConf) existing.confidence = entry.confidence;
        if (entry.year != null) existing.year = entry.year;
        if (entry.note) existing.note = entry.note;
        // keep both kinds noted
        if (existing.kind !== entry.kind) existing.kind = existing.kind + '+' + entry.kind;
      }
      return;
    }
    hop.people.push(entry);
  }

  // 1) Lifetime hops: birth → death (or burial), year from immigration when known
  for (const p of people.values()) {
    if (p.living) continue;
    const from = resolvePlace(p.birth?.place);
    const to = resolvePlace(p.death?.place) || resolvePlace(p.burial?.place);
    if (!from || !to || from === to) continue;
    const imm = immigrationInfo(p);
    const conf = weakerConf(
      p.birth?.confidence || p.confidence || 'U',
      (p.death?.confidence || p.burial?.confidence || p.confidence || 'U')
    );
    const conf2 = imm ? weakerConf(conf, imm.confidence) : conf;
    // If immigration is present, use its confidence for the move itself when stronger narrative
    const moveConf = imm ? weakerConf(imm.confidence, conf) : conf2;
    addPersonHop({
      from,
      to,
      personId: p.id,
      year: estimateLifetimeYear(p, imm),
      confidence: moveConf,
      kind: imm ? 'lifetime+immigration' : 'lifetime',
      note: imm ? imm.text : null,
    });
  }

  // 2) Across generations: parent birth hub → child birth hub
  for (const p of people.values()) {
    if (p.living) continue;
    const childHub = resolvePlace(p.birth?.place);
    if (!childHub) continue;
    const childYear = yearOf(p.birth?.date);
    const linkConf = p.parents?.confidence || 'U';
    for (const role of ['father', 'mother']) {
      const pid = p.parents?.[role];
      if (!pid || !people.has(pid)) continue;
      const par = people.get(pid);
      if (par.living) continue;
      const parentHub = resolvePlace(par.birth?.place);
      if (!parentHub || parentHub === childHub) continue;
      const conf = weakerConf(
        weakerConf(par.birth?.confidence || par.confidence || 'U', p.birth?.confidence || p.confidence || 'U'),
        linkConf
      );
      addPersonHop({
        from: parentHub,
        to: childHub,
        personId: p.id,
        year: childYear,
        confidence: conf,
        kind: 'generation',
        note: 'Parent birth (' + par.name + ') → child birth',
      });
    }
  }

  // Finalize hops: side mix, year span, stroke scale, best confidence for styling
  const hops = [];
  for (const hop of hopMap.values()) {
    hop.people.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.name.localeCompare(b.name, 'en'));
    const sides = new Set(hop.people.map((x) => x.side).filter((s) => s === 'blake' || s === 'katie' || s === 'both'));
    const hasBlake = [...sides].some((s) => s === 'blake' || s === 'both');
    const hasKatie = [...sides].some((s) => s === 'katie' || s === 'both');
    let side = 'neither';
    if (hasBlake && hasKatie) side = 'both';
    else if (hasBlake) side = 'blake';
    else if (hasKatie) side = 'katie';

    // Best (strongest) and weakest confidence among people
    let best = 'U', worst = 'C';
    const years = [];
    for (const pe of hop.people) {
      if (CONF_RANK[pe.confidence] > CONF_RANK[best]) best = pe.confidence;
      if (CONF_RANK[pe.confidence] < CONF_RANK[worst]) worst = pe.confidence;
      if (pe.year != null) years.push(pe.year);
    }
    // Display confidence: if any C, treat as C for solid line when filtering?
    // Spec: Solid = C, Dashed = P, U hidden by default.
    // A hop with mixed people: use the strongest among visible? Or draw by worst?
    // Better: each hop gets a confidence = strongest among its people for "is this hop confirmed",
    // but we also store count by confidence. For arrow style use strongest so confirmed
    // routes show solid even if one U person is also listed — when U is excluded from view,
    // recompute. Client will filter people and recompute style.
    hops.push({
      id: hop.id,
      from: hop.from,
      to: hop.to,
      side,
      confidence: best,
      count: hop.people.length,
      yearMin: years.length ? Math.min(...years) : null,
      yearMax: years.length ? Math.max(...years) : null,
      people: hop.people,
    });
  }

  hops.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

  const allYears = hops.flatMap((h) => [h.yearMin, h.yearMax]).filter((y) => y != null);
  const yearRange = allYears.length
    ? { min: Math.min(...allYears), max: Math.max(...allYears) }
    : { min: 1650, max: 1960 };

  // Featured story routes (hub id chains + captions)
  const stories = [
    {
      id: 'waldensian-black-sea',
      label: 'Waldensian → Black Sea → Dakotas → WA',
      caption: 'Waldensian families left the Queyras for Württemberg colonies, then Black Sea / Bessarabian settlements, before Dakota homesteads and Eastern Washington.',
      hubs: ['queyras', 'wurttemberg', 'bessarabia', 'crimea', 'dakotas', 'eastern-washington'],
      sides: ['blake', 'katie'],
    },
    {
      id: 'nordic-up',
      label: 'Finland & Småland → Upper Peninsula',
      caption: 'Finnish Ostrobothnia and Swedish Småland lines crossed to Michigan’s Upper Peninsula mining and mill towns in the late nineteenth century.',
      hubs: ['ostrobothnia', 'smaland', 'upper-peninsula', 'illinois', 'iowa', 'mid-michigan'],
      sides: ['blake', 'katie'],
    },
    {
      id: 'british-isles-canada-mi',
      label: 'British Isles → Ontario/Quebec → Michigan',
      caption: 'Scottish, English, Irish, and French-Canadian ancestors settled Lanark County and the Lower St. Lawrence before moving into Michigan.',
      hubs: ['berwickshire', 'scotland-central', 'yorkshire', 'northumberland', 'ulster', 'lanark-on', 'lower-st-lawrence', 'central-quebec', 'wakefield-qc', 'upper-peninsula', 'alpena', 'mid-michigan'],
      sides: ['blake'],
    },
    {
      id: 'south-texas-mi',
      label: 'Georgia/Alabama → East Texas → Michigan',
      caption: 'Southern U.S. lines moved through Georgia and Alabama into East Texas (and German Texan Washington County), with later ties into Michigan.',
      hubs: ['georgia', 'alabama', 'tennessee', 'virginia', 'washington-co-tx', 'east-texas', 'north-texas', 'mid-michigan'],
      sides: ['katie', 'blake'],
    },
    {
      id: 'gfr-dakotas',
      label: 'Bessarabia & Crimea → Dakotas',
      caption: 'Germans from Russia left Bessarabian and Crimean colonies for the Dakota prairies around the turn of the twentieth century.',
      hubs: ['bessarabia', 'crimea', 'caucasus', 'dakotas', 'eastern-washington'],
      sides: ['blake', 'katie'],
    },
    {
      id: 'german-texans',
      label: 'Germany → Washington County, TX',
      caption: 'Westphalian and other German immigrants settled Washington County, Texas, forming the Mohr / Krueger German-Texan base.',
      hubs: ['wehdem', 'germany-other', 'washington-co-tx', 'east-texas'],
      sides: ['katie'],
    },
  ];

  const journeys = computeAllLifeJourneys(people, placesApi, peopleMeta);

  return {
    hubs: hubs.map((h) => ({
      id: h.id,
      label: h.label,
      region: h.region,
      lat: h.lat,
      lon: h.lon,
    })),
    hops,
    people: peopleMeta,
    journeys,
    lifePeople: Object.keys(journeys)
      .map((id) => ({
        id,
        name: peopleMeta[id]?.name || people.get(id)?.name || id,
        side: peopleMeta[id]?.side || 'neither',
        stopCount: journeys[id].stops.length,
      }))
      .filter((p) => p.stopCount >= 2 && p.side !== 'neither')
      .sort((a, b) => a.name.localeCompare(b.name, 'en')),
    sides: {
      blake: { rootId: blakeRoot, count: [...blakeSide].filter((id) => people.get(id) && !people.get(id).living).length },
      katie: { rootId: katieRoot, count: [...katieSide].filter((id) => people.get(id) && !people.get(id).living).length },
    },
    yearRange,
    stories,
    colors: {
      blake: '#2f6db5',
      katie: '#c45c26',
    },
  };
}

/**
 * Build chronological geolocated life stops for one person (birth, marriage,
 * residence/census/immigration facts that resolve to a hub, death/burial).
 */
export function lifeStopsFor(p, resolvePlace) {
  if (!p || p.living) return [];
  const stops = [];
  const push = (stop) => {
    if (!stop.hub) return;
    stops.push(stop);
  };

  if (p.birth?.place) {
    push({
      kind: 'birth',
      label: 'Born',
      year: yearOf(p.birth.date),
      date: p.birth.date || null,
      place: p.birth.place,
      hub: resolvePlace(p.birth.place),
      confidence: p.birth.confidence || p.confidence || 'U',
      text: [p.birth.date, p.birth.place].filter(Boolean).join(', '),
      sources: p.birth.sources || [],
    });
  }

  for (const s of p.spouses || []) {
    const m = s.marriage;
    if (!m?.place) continue;
    push({
      kind: 'marriage',
      label: 'Married',
      spouseId: s.person || null,
      spouseName: s.name || null,
      year: yearOf(m.date),
      date: m.date || null,
      place: m.place,
      hub: resolvePlace(m.place),
      confidence: m.confidence || 'U',
      text: [m.date, m.place].filter(Boolean).join(', '),
      sources: m.sources || [],
    });
  }

  for (const f of p.facts || []) {
    const type = String(f.type || '');
    if (!/immigration|emigration|residence|census|homestead|moved|migration/i.test(type)) continue;
    const text = String(f.text || '');
    const hub = resolvePlace(text);
    if (!hub) continue;
    const years = [...text.matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)].map((m) => +m[1]);
    push({
      kind: /immigration|emigration/i.test(type) ? 'migration' : 'residence',
      label: type,
      year: years.length ? Math.min(...years) : null,
      date: years.length ? String(Math.min(...years)) : null,
      place: text.slice(0, 120),
      hub,
      confidence: f.confidence || 'U',
      text,
      sources: f.sources || [],
    });
  }

  if (p.death?.place) {
    push({
      kind: 'death',
      label: 'Died',
      year: yearOf(p.death.date),
      date: p.death.date || null,
      place: p.death.place,
      hub: resolvePlace(p.death.place),
      confidence: p.death.confidence || p.confidence || 'U',
      text: [p.death.date, p.death.place].filter(Boolean).join(', '),
      sources: p.death.sources || [],
    });
  } else if (p.burial?.place) {
    push({
      kind: 'burial',
      label: 'Buried',
      year: yearOf(p.burial.date),
      date: p.burial.date || null,
      place: p.burial.place,
      hub: resolvePlace(p.burial.place),
      confidence: p.burial.confidence || p.confidence || 'U',
      text: [p.burial.date, p.burial.place].filter(Boolean).join(', '),
      sources: p.burial.sources || [],
    });
  }

  // Stable chronological order; unknown years last but keep relative kind order.
  const kindRank = { birth: 0, migration: 1, residence: 2, marriage: 3, death: 4, burial: 5 };
  stops.sort((a, b) => {
    const ay = a.year ?? 9999, by = b.year ?? 9999;
    if (ay !== by) return ay - by;
    return (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9);
  });

  return stops.map((s, i) => ({ ...s, n: i + 1 }));
}

function computeAllLifeJourneys(people, placesApi, peopleMeta) {
  const { resolvePlace, hubs } = placesApi;
  const hubById = new Map(hubs.map((h) => [h.id, h]));
  const out = {};
  for (const p of people.values()) {
    if (p.living) continue;
    const raw = lifeStopsFor(p, resolvePlace);
    if (raw.length < 2) continue;
    const stops = raw.map((s) => {
      const hub = hubById.get(s.hub);
      let label = s.label;
      if (s.kind === 'marriage') {
        const spouse = s.spouseId && people.get(s.spouseId);
        const who = spouse?.name || s.spouseName;
        if (who) label = 'Married (' + who + ')';
      }
      return {
        n: s.n,
        kind: s.kind,
        label,
        year: s.year,
        date: s.date,
        place: s.place,
        hub: s.hub,
        hubLabel: hub?.label || s.hub,
        lat: hub?.lat ?? null,
        lon: hub?.lon ?? null,
        confidence: s.confidence,
        text: s.text,
        sources: s.sources || [],
      };
    }).filter((s) => s.lat != null && s.lon != null);
    if (stops.length < 2) continue;
    out[p.id] = {
      id: p.id,
      name: p.name,
      side: peopleMeta[p.id]?.side || 'neither',
      stops,
    };
  }
  return out;
}

/** People with enough geolocated stops for a "View life map" link. */
export function lifeMapEligibleIds(people, placesApi) {
  const { resolvePlace } = placesApi;
  const ids = new Set();
  for (const p of people.values()) {
    if (p.living) continue;
    if (lifeStopsFor(p, resolvePlace).length >= 2) ids.add(p.id);
  }
  return ids;
}
