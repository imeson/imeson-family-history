// Origin-flag classification for person cards and pages.
// Strict rule: a flag only when the person's own origin is a single place
// and no known ancestry points elsewhere. Show only at confidence C or P.

export const FLAG_META = {
  de: {
    file: 'de.svg',
    short: 'German',
    label: 'German origin',
    gfrLabel: 'German origin (Germans from Russia)',
  },
  fi: { file: 'fi.svg', short: 'Finnish', label: 'Finnish origin' },
  se: { file: 'se.svg', short: 'Swedish', label: 'Swedish origin' },
  'gb-sct': { file: 'gb-sct.svg', short: 'Scottish', label: 'Scottish origin' },
  'gb-eng': { file: 'gb-eng.svg', short: 'English', label: 'English origin' },
  ie: { file: 'ie.svg', short: 'Irish', label: 'Irish origin' },
  'ca-qc': { file: 'ca-qc.svg', short: 'French-Canadian', label: 'French-Canadian (Quebec) origin' },
  fr: { file: 'fr.svg', short: 'French', label: 'French origin (Waldensian/Huguenot)' },
};

const REGION_NAME = {
  de: 'German',
  fi: 'Finnish',
  se: 'Swedish',
  'gb-sct': 'Scottish',
  'gb-eng': 'English',
  ie: 'Irish',
  'ca-qc': 'Quebec / French-Canadian',
  fr: 'French (Waldensian/Huguenot)',
};

const CONF_RANK = { C: 3, P: 2, U: 1 };
const weaker = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  return CONF_RANK[a] <= CONF_RANK[b] ? a : b;
};

const re = (s) => new RegExp(s, 'i');

// Places that mark a Waldensian refugee colony in Württemberg (ambiguous DE vs FR).
const COLONY_RE = re('Schönenberg|Dürrmenz|Duerrmenz|Ötisheim|Otisheim|Queyras\\s*/\\s*Dürrmenz');

// North America / ambiguous — never an origin flag by itself.
const NA_RE = re(
  [
    'Ontario', 'Quebec, Canada', 'Canada\\b', 'Michigan', 'North Dakota', 'South Dakota',
    'Washington(?!,\\s*Washington)', 'Texas', 'Alabama', 'Georgia', 'Tennessee', 'Florida',
    'Illinois', 'Nebraska', 'Colorado', 'Iowa', 'Pennsylvania', 'Wisconsin', 'Minnesota',
    'California', 'Ohio', 'New York', 'Kansas', 'Oklahoma', 'Missouri', 'Arkansas',
    'United States', '\\bUSA\\b', '\\bU\\.S\\.', 'Lanark', 'Perth', 'Drummond', 'Bathurst',
    'Wakefield', 'Ishpeming', 'Negaunee', 'Alpena', 'Lansing', 'Iron Mountain', 'Hermansville',
    'Foster City', 'Breen', 'Menominee', 'Marquette', 'Dickinson', 'Warden', 'Othello',
    'Lehr', 'Venturia', 'Eureka', 'Kulm, North', 'Tyler', 'Belton', 'Denton', 'Bibb',
    'Shelby', 'Smith Co', 'Fort Worth', 'Tarrant', 'Dallas', 'Orlando', 'Chicago',
    'Graball', 'Washington Co\\., Texas', 'Platte Co', 'Adams Co', 'Grant Co',
    'Ontonagon', 'Mass City', 'Greenland', 'Grand Rapids', 'Wyoming, Michigan',
    'East Lansing', 'Chapel Hill Memorial', 'Fairmount', 'Sunset Memorial',
    'Cemetery Park', 'Evergreen Cemetery', 'Rose Hill', 'Oakwood Cemetery',
    'Rest Haven', 'Elmwood Cemetery', 'Mount Hope', 'Friedens Church',
  ].join('|')
);

// Origin regions (checked before NA so "Wakefield, Quebec" etc. need care).
function regionOfPlace(place) {
  if (!place || typeof place !== 'string') return null;
  const p = place.trim();
  if (!p) return null;
  if (COLONY_RE.test(p)) return 'colony';
  // Ambiguous dual places (e.g. "Ontario (or England)") are not an origin.
  if (re('Ontario\\s*\\(or\\s*England\\)|England\\s*\\(or\\s*Ontario\\)|Canada\\s*/\\s*Ontario|or England').test(p)
    && re('Ontario|Canada').test(p)) return 'na';

  // Waldensian/Huguenot France (before generic Germany/Württemberg checks).
  if (re('Abriès|Abries|Queyras|Dauphiné|Dauphine|Les Meyriès|Bobbio Pellice|Piedmont').test(p)
    && re('France|Dauphin|Queyras|Piedmont|Meyriès').test(p)) {
    return 'fr';
  }
  if (re('^France$|, France$').test(p) && !re('Württemberg|Wuerttemberg|Russia|Bessarabia').test(p)) {
    return 'fr';
  }

  // Finland
  if (re('Finland|Lohtaja|Kaarlela|Korplax|Lohtea|Ostrobothnia|Räiha|Raiha').test(p)) return 'fi';

  // Sweden
  if (re('Sweden|Sverige|Jönköping|Jonkoping|Ölmstad|Olmstad|Skärstad|Skarstad|Tofteryd|Småland|Smaland').test(p)
    && !re('Illinois|Iowa|Michigan|Minnesota|Wisconsin').test(p)) return 'se';

  // Scotland
  if (re('Scotland|Berwickshire|Channelkirk|Dundee|Glasgow|Ayrshire|Lanarkshire').test(p)
    && !re('Ontario|Canada|Michigan').test(p)) return 'gb-sct';

  // Ireland
  if (re('Ireland|Donegal|Belfast|Tyrone|Ulster|Dublin|Cork|Galway').test(p)
    && !re('Ontario|Canada|Michigan|Texas').test(p)) return 'ie';

  // Quebec / French-Canadian (before generic Canada NA)
  if (re('\\bQuebec\\b|\\bQuébec\\b|\\bBic\\b|Rimouski|Kamouraska|Montmagny|Beauce|Saguenay|Trois-Rivières|Montreal|Montréal').test(p)
    && !re('Wakefield').test(p)) {
    // Wakefield, Quebec is Ontario-border English/Scottish settlement — treat as NA unless clearly French-Canadian elsewhere.
    return 'ca-qc';
  }
  if (re('Wakefield, Quebec').test(p)) return 'na';

  // England
  if (re('England|Yorkshire|Howden|Northumberland|Yorkshire|East Riding|Lancashire|London|Yorkshire').test(p)
    && !re('New England|Ontario|Canada').test(p)) return 'gb-eng';

  // Germans from Russia / Germany (incl. Black Sea / Caucasus colonist settlements)
  if (re(
    [
      'Bessarabia', 'Friedenstal', 'Crimea', 'Neusatz', 'Tarutino', 'Borodino', 'Kulm, Akkerman',
      'Wittenberg', 'Vittenberg', 'Alexanderhilf', 'Großliebental', 'Grossliebental',
      'Güldendorf', 'Guldendorf', 'Johannestal', 'South Russia', 'Black Sea',
      'Württemberg', 'Wuerttemberg', 'Sindelfingen', 'Dobel', 'Neuenbürg', 'Neuenburg',
      'Zaisersweiher', 'Pfalz', 'Neuburg am Rhein', 'Germersheim', 'Prussia', 'Königshetz', 'Konigshetz',
      '\\bGermany\\b', '\\bWorms\\b', '\\bAnhalt\\b', 'Drohndorf', 'Novorossiysk', 'Novorossijsk',
      'Waterloo or Crimea', 'Waterloo, near Odessa', '^Waterloo$', 'Crimea or Waterloo',
      'Russian Empire', 'Akkerman', 'Hoffnungsfeld', 'Dagestan', 'Agai-Bellon',
      'North Caucasus', 'Caucasus', 'Khasavyurt', 'Schiss-Khutor', 'Schiß',
      // Polish / Prussian staging places used by colonist lines in this tree
      '^Poland$', 'Mogoweitz', 'Wubudna',
      // bare "Russia [sic]" appears on colonist children
      '^Russia', 'Russia \\[sic\\]',
    ].join('|')
  ).test(p)) return 'de';

  if (NA_RE.test(p)) return 'na';
  return null;
}

function placeEvidence(p) {
  const birth = p.birth?.place;
  const br = regionOfPlace(birth);
  if (br && br !== 'na') {
    return { region: br, conf: p.birth?.confidence || 'U', basis: 'birth', place: birth };
  }
  // No birthplace (or NA): death/burial in origin region, capped at P.
  for (const k of ['death', 'burial']) {
    const place = p[k]?.place;
    const r = regionOfPlace(place);
    if (r && r !== 'na' && r !== 'colony') {
      return { region: r, conf: weaker(p[k]?.confidence || 'U', 'P'), basis: k, place };
    }
  }
  if (br === 'colony') return { region: 'colony', conf: p.birth?.confidence || 'U', basis: 'birth', place: birth };
  if (br === 'na') return { region: 'na', conf: p.birth?.confidence || 'U', basis: 'birth', place: birth };
  return null;
}

function isGfr(noteBits) {
  return noteBits.some((t) => /Bessarabia|Crimea|South Russia|Russian Empire|colonist|Germans from Russia|Friedenstal|Tarutino|Borodino|Kulm|Neusatz|Alexanderhilf|Waterloo/i.test(t));
}

/**
 * Compute origin flags for every person.
 * @param {Map<string, object>} people  unscrubbed person records
 * @returns {Map<string, object|null>} id -> { flag, confidence, reason, label, title, gfr } or null
 */
export function computeOrigins(people) {
  const memo = new Map();

  function raw(id, stack = new Set()) {
    if (memo.has(id)) return memo.get(id);
    if (stack.has(id)) return { status: 'unknown', reason: 'cycle' };
    stack.add(id);
    const p = people.get(id);
    if (!p) { memo.set(id, null); return null; }

    // Optional YAML override
    if (p.origin !== undefined) {
      if (p.origin === 'none' || p.origin === null || p.origin?.flag === 'none') {
        const o = { status: 'none', reason: p.origin?.reason || 'overridden to none' };
        memo.set(id, o);
        return o;
      }
      if (p.origin && p.origin.flag) {
        const flag = p.origin.flag;
        const meta = FLAG_META[flag];
        const conf = p.origin.confidence || 'P';
        // Same rule as makeShow: only C/P flags are shown (U stays recorded but hidden).
        if (conf !== 'C' && conf !== 'P') {
          const o = {
            status: 'hide-U',
            flag,
            confidence: conf,
            reason: p.origin.reason || `origin would be ${flag} but support is only U`,
          };
          memo.set(id, o);
          return o;
        }
        const gfr = !!p.origin.gfr || /germans from russia/i.test(p.origin.label || '');
        const label = p.origin.label || (gfr ? meta?.gfrLabel : meta?.label) || flag;
        const reason = p.origin.reason || 'manual override';
        const o = {
          status: 'show', flag, confidence: conf, reason, label, gfr,
          title: titleFor(label, conf),
        };
        memo.set(id, o);
        return o;
      }
    }

    // Person identity unverified overall → never show
    if (p.confidence === 'U') {
      const o = { status: 'unknown', reason: 'person identity unverified (U)' };
      memo.set(id, o);
      return o;
    }

    const ev = placeEvidence(p);
    const f = p.parents?.father, m = p.parents?.mother;
    const fO = f ? raw(f, stack) : null;
    const mO = m ? raw(m, stack) : null;
    const fShow = fO?.status === 'show' ? fO : null;
    const mShow = mO?.status === 'show' ? mO : null;
    const parentLink = p.parents?.confidence || 'U';

    const ownRegion = ev?.region;
    const inOrigin = ownRegion && ownRegion !== 'na' && ownRegion !== 'colony';

    let result;

    // Colony birth to two Waldensian/Huguenot (France) parents → France flag (proposal exception).
    if (ownRegion === 'colony' && fShow && mShow && fShow.flag === 'fr' && mShow.flag === 'fr') {
      let conf = weaker(weaker(fShow.confidence, mShow.confidence), parentLink);
      conf = weaker(conf, p.confidence || 'U');
      result = makeShow('fr', conf, 'born in the Waldensian refugee colony at Dürrmenz/Schönenberg to two Dauphiné/Waldensian parents', false);
    } else if (ownRegion === 'colony') {
      result = { status: 'colony', reason: 'born in a Waldensian refugee colony in Württemberg (Schönenberg/Dürrmenz); German vs Waldensian-French origin is ambiguous' };
    } else if (fShow && mShow) {
      if (fShow.flag !== mShow.flag) {
        result = { status: 'mixed', reason: `parents point to different origins (${fShow.flag} + ${mShow.flag})` };
      } else {
        // Both parents same flag. Confidence from person + parents + link; birthplace
        // confidence is included only when it is C/P corroboration (not U alone).
        let conf = weaker(weaker(fShow.confidence, mShow.confidence), parentLink);
        conf = weaker(conf, p.confidence || 'U');
        if (inOrigin && ownRegion === fShow.flag && ev.conf && ev.conf !== 'U') conf = weaker(conf, ev.conf);
        else if (inOrigin && ownRegion !== 'na' && ownRegion !== fShow.flag) {
          result = { status: 'mixed', reason: `own birthplace ${ownRegion} disagrees with parents ${fShow.flag}` };
        }
        if (!result) {
          const gfr = fShow.gfr || mShow.gfr || (ev && isGfr([ev.place || '']));
          const note = gfr ? 'Germans from Russia (colonist line)' : '';
          const reason = inOrigin && ownRegion === fShow.flag
            ? 'both parents same origin; own birthplace agrees'
            : 'both parents same origin';
          result = makeShow(fShow.flag, conf, reason, gfr, note);
        }
      }
    } else if (fShow || mShow) {
      const one = fShow || mShow;
      const otherKnown = (f && !fShow && fO && fO.status && fO.status !== 'unknown' && fO.status !== 'none')
        || (m && !mShow && mO && mO.status && mO.status !== 'unknown' && mO.status !== 'none');
      if (otherKnown && (fO?.status === 'mixed' || mO?.status === 'mixed')) {
        result = { status: 'mixed', reason: 'descends from a mixed line' };
      } else if (inOrigin && ownRegion === one.flag) {
        // Born in origin country with one documented parent from there → P
        let conf = weaker(weaker(one.confidence, parentLink), 'P');
        conf = weaker(conf, weaker(p.confidence || 'U', ev.conf));
        const gfr = one.gfr || isGfr([ev.place || '']);
        result = makeShow(one.flag, conf, `born in ${REGION_NAME[one.flag] || one.flag} region; one parent documented from there, other parent not recorded`, gfr);
      } else if (!inOrigin) {
        // US/Canada or no place: one side only → no flag
        result = { status: 'partial', reason: `one parent documented ${REGION_NAME[one.flag] || one.flag}, other parent origin unknown` };
      } else {
        result = { status: 'partial', reason: `one parent documented ${REGION_NAME[one.flag] || one.flag}; own place does not confirm` };
      }
    } else if (inOrigin) {
      // Own origin from birthplace; parents not recorded or unplaced
      let conf = weaker(p.confidence || 'U', ev.conf);
      if (conf === 'U') {
        result = { status: 'hide-U', reason: `origin would be ${REGION_NAME[ownRegion] || ownRegion} but support is only U` };
      } else {
        const gfr = isGfr([ev.place || '', ...(p.notes ? [p.notes] : []), ...((p.facts || []).map((x) => x.text || ''))]);
        // Poland / Russia without more context: still DE in this tree's colonist lines (matches prior classification).
        result = makeShow(ownRegion, conf, `born in ${REGION_NAME[ownRegion] || ownRegion} region (${ev.place}); parents not recorded or unplaced`, gfr);
      }
    } else if (fO?.status === 'mixed' || mO?.status === 'mixed') {
      result = { status: 'mixed', reason: 'descends from a mixed line' };
    } else if (ownRegion === 'na') {
      result = { status: 'unknown', reason: `birthplace ${ev.place} is North America/ambiguous, parents give no origin` };
    } else {
      result = { status: 'unknown', reason: 'no birthplace, parents give no origin' };
    }

    // Propagate mixed from both-parent disagreement already handled; also if a shown ancestor line is mixed via one parent unknown+mixed
    if (!result) result = { status: 'unknown', reason: 'unclassified' };

    memo.set(id, result);
    stack.delete(id);
    return result;
  }

  function makeShow(flag, conf, reason, gfr, extraNote) {
    if (conf !== 'C' && conf !== 'P') return { status: 'hide-U', reason: 'support only U' };
    const meta = FLAG_META[flag];
    const label = gfr && flag === 'de' ? meta.gfrLabel : meta.label;
    let fullReason = reason;
    if (extraNote) fullReason = reason;
    return {
      status: 'show',
      flag,
      confidence: conf,
      reason: fullReason,
      label,
      gfr: !!(gfr && flag === 'de'),
      note: extraNote || (gfr && flag === 'de' ? 'Germans from Russia (colonist line)' : ''),
      title: titleFor(label, conf),
    };
  }

  function titleFor(label, conf) {
    const base = label.replace(/^German origin/, 'German').replace(/^Finnish origin/, 'Finnish')
      .replace(/^Swedish origin/, 'Swedish')
      .replace(/^Scottish origin/, 'Scottish').replace(/^English origin/, 'English')
      .replace(/^Irish origin/, 'Irish').replace(/^French-Canadian \(Quebec\) origin/, 'French-Canadian')
      .replace(/^French origin \(Waldensian\/Huguenot\)/, 'French (Waldensian/Huguenot)');
    // Keep full label for accessibility; append probable.
    const pretty = label;
    if (conf === 'P') return pretty + ', probable';
    return pretty;
  }

  const out = new Map();
  for (const id of people.keys()) {
    const r = raw(id);
    // Living people: never show a flag (Blake's decision).
    if (r?.status === 'show' && people.get(id).living) {
      out.set(id, { ...r, status: 'living-hidden', show: false });
    } else if (r?.status === 'show') {
      out.set(id, { ...r, show: true });
    } else {
      out.set(id, r ? { ...r, show: false } : null);
    }
  }
  return out;
}

export function flagImgHtml(origin, { size = 'card' } = {}) {
  if (!origin?.show || !origin.flag) return '';
  const meta = FLAG_META[origin.flag];
  if (!meta) return '';
  const cls = size === 'page' ? 'origin-flag origin-flag-page' : 'origin-flag';
  const alt = origin.title || origin.label;
  const title = origin.title || origin.label;
  return `<img class="${cls}" src="/flags/${meta.file}" width="${size === 'page' ? 24 : 18}" height="${size === 'page' ? 16 : 12}" alt="${escAttr(alt)}" title="${escAttr(title)}" loading="lazy" decoding="async">`;
}

function escAttr(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
