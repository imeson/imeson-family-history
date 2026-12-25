// Turns the family data into plain page descriptions for a theme.
//
// A theme never sees the raw data or how it was loaded: it receives these objects and returns
// HTML. Run this only after the living-people privacy step in build.mjs.
import { esc, linkify } from './html.mjs';
import { flagImgHtml } from './origin.mjs';
import { firstGivenName } from './insights.mjs';

const SUFFIX = /^(?:Sr|Jr|I{1,3}|IV)\.?$/;
const PARTICLE = /^(?:de|du|la|le|van|von|der|zu|st\.?|mc|mac|o')$/i;

// 'Johann Friedrich "John" Bellon Sr.' -> 'John Bellon Sr.'; 'Marie (Weixel) Bellon' -> 'Marie Weixel'
export function shortName(p) {
  const full = String(p.name || '').trim();
  const given = full.match(/"([^"]+)"/)?.[1] || firstGivenName(full);
  if (!given || /\b(?:child|unknown|or|daughter|son)\b/i.test(full)) return full;
  const birthName = p.sex === 'F' && full.match(/^[^(]+\s\(([^)]+)\)\s*\S/)?.[1];
  const parts = full.replace(/"[^"]*"/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/,/g, ' ').trim().split(/\s+/);
  const suffix = parts.length > 2 && SUFFIX.test(parts.at(-1)) ? parts.pop() : '';
  if (birthName && !/\d|\?/.test(birthName)) return given + ' ' + birthName;
  if (parts.length < 2) return full;
  let i = parts.length - 1;
  while (i > 1 && PARTICLE.test(parts[i - 1])) i--;
  return [given, ...parts.slice(i), suffix].filter(Boolean).join(' ');
}

const plural = (n, one, many) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const spell = n => NUMBER[n] || String(n);
const asText = x => typeof x === 'string' ? x : Object.entries(x || {}).map(([k, v]) => k + (v != null && v !== '' ? ': ' + v : '')).join(' ');
const eventText = e => [e?.date, e?.place].filter(Boolean).join(', ');

export function createViews({ config, people, sources, stories, frontPage, origins, children, spouses, siblingsOf, lifespan, main, extra, documentsByPerson = new Map(), lifeMapIds = new Set() }) {
  const href = id => '/people/' + id + '/';
  const srcs = list => [...new Set(list || [])].map(s => sources.get(s)).filter(Boolean).map(s => ({ id: s.id, title: s.title, url: s.url }));
  const portraitOf = p => {
    const im = (p.images || []).find(i => i.portrait);
    return im ? { src: '/' + im.file, caption: im.caption || p.name, focus: im.focus || null } : null;
  };
  const card = (id, more = {}) => {
    const p = people.get(id);
    return { id, name: p.name, short: shortName(p), href: href(id), lifespan: lifespan(p), portrait: portraitOf(p), initial: (firstGivenName(p.name) || p.name).charAt(0), ...more };
  };
  // [[person-id]] becomes a link, except on that person's own page.
  const linkStory = (text, own) => esc(text).replace(/\[\[([a-z0-9-]+)\]\]/gi, (_, id) => id === own ? esc(people.get(id).name) : people.has(id) ? '<a href="' + href(id) + '">' + esc(people.get(id).name) + '</a>' : esc(id));
  const storyPeople = st => [...new Set([...(st.people || []), ...[...String(st.text).matchAll(/\[\[([a-z0-9-]+)\]\]/gi)].map(m => m[1])])];

  // How a person relates to the start person of a tree, or null if they are not on it.
  function relationIn(tree, id) {
    const g = tree.gen.get(id);
    if (g) return tree.rootFirst + "'s " + tree.relName(g, people.get(id).sex);
    if (g === 0) return null;
    const sib = tree.layouts.full.nodes.find(n => n.id === id && n.kind === 'sibling');
    if (!sib) return null;
    const sex = people.get(id).sex, og = tree.gen.get(sib.of);
    return (sib.half ? 'Half-' : '') + (sex === 'M' ? 'brother' : sex === 'F' ? 'sister' : 'sibling') + ' of '
      + (og === 0 ? tree.rootFirst : tree.rootFirst + "'s " + tree.relName(og, people.get(sib.of).sex));
  }

  function placement(id) {
    const on = (T, path) => ({ T, path, inTree: T.onTree.has(id) });
    let at = on(main, '/tree/'), relation = id === main.ROOTID ? 'Root of this tree' : relationIn(main, id);
    if (!main.gen.has(id)) for (const t of extra) if (t.T.gen.has(id) || t.T.onTree.has(id)) {
      at = on(t.T, t.path);
      relation = t.T.gen.get(id) === 0 ? [relation, 'start of ' + t.label].filter(Boolean).join(', ') : relationIn(t.T, id) || relation;
      break;
    }
    const br = at.T.branches.find(b => b.key === at.T.branch.get(id));
    return { relation, inTree: at.inTree, treeHref: at.path + '?focus=' + encodeURIComponent(id), branch: br ? { label: br.label, color: br.color } : null };
  }

  function person(id) {
    const p = people.get(id), origin = origins.get(id);
    const { father, mother } = p.parents || {};
    const parentIds = [father, mother].filter(Boolean);
    const marriages = [
      ...[...(spouses.get(id) || [])].map(([sid, rec]) => ({ card: card(sid), name: people.get(sid).name, marriage: rec.marriage })),
      ...(p.spouses || []).filter(s => s.name).map(s => ({ card: null, name: s.name, marriage: s.marriage, confidence: s.confidence, note: s.note })),
    ];

    // Each row of evidence: what we say, how sure we are, and the records behind it.
    const evidence = [];
    const row = (label, text, e) => evidence.push({ label, text, confidence: e.confidence || null, sources: srcs(e.sources) });
    if (p.birth) row('Born', eventText(p.birth), p.birth);
    if (parentIds.length) row('Parents', parentIds.map(x => people.get(x).name).join(' and '), p.parents);
    for (const m of marriages) if (m.marriage) row('Married', [m.name, eventText(m.marriage)].filter(Boolean).join(', '), m.marriage);
    if (p.death) row('Died', eventText(p.death), p.death);
    if (p.burial) row('Buried', eventText(p.burial), p.burial);
    for (const f of p.facts || []) row(f.type, f.text, f);

    const used = [
      ...evidence.flatMap(e => e.sources.map(s => s.id)),
      ...(p.audio || []).map(a => a.source), ...(p.images || []).map(i => i.source), ...(p.sources || []),
    ].filter(Boolean);
    const own = p.story ? [].concat(p.story) : null;
    const childIds = children.get(id) || [];
    const otherParent = c => { const q = people.get(c).parents || {}; return [q.father, q.mother].find(x => x && x !== id); };
    // With more than one spouse, say whose children these are: once if they all share a parent, else on each.
    const others = (spouses.get(id)?.size || 0) > 1 ? new Set(childIds.map(otherParent)) : new Set();
    const oneOther = others.size === 1 ? [...others][0] : null;
    return {
      ...card(id),
      alsoKnownAs: p.also_known_as || [],
      living: !!p.living,
      confidence: p.confidence || null,
      ...placement(id),
      openTrees: extra.filter(t => t.root === id).map(t => ({ label: t.label, href: t.path })),
      origin: origin?.show ? { label: origin.label, reason: origin.reason, confidence: origin.confidence, flagHtml: flagImgHtml(origin, { size: 'page' }) } : null,
      story: own ? own.map(x => linkStory(x, id)) : null,
      stories: own ? [] : stories.filter(st => storyPeople(st).includes(id)).map(st => ({ title: st.title, html: linkStory(st.text, id) })),
      evidence,
      parents: parentIds.map(x => card(x)),
      spouses: marriages.map(m => ({ name: m.name, card: m.card, note: m.note || null, confidence: m.marriage ? null : m.confidence || null })),
      childCount: childIds.length ? plural(childIds.length, 'child', 'children') + (oneOther ? ' with ' + people.get(oneOther).name : '') : '',
      children: childIds.map(c => {
        const cp = people.get(c), other = otherParent(c);
        return card(c, { confidence: cp.parents?.confidence || null, note: others.size > 1 && other ? 'with ' + people.get(other).name : '' });
      }),
      siblings: siblingsOf(id).map(([s, kind]) => card(s, { note: kind === 'half' ? 'half' : '' })),
      conflicts: (p.conflicts || []).map(x => linkify(asText(x))),
      questions: (p.open_questions || []).map(x => linkify(asText(x))),
      notesHtml: p.notes ? linkify(p.notes) : '',
      audio: (p.audio || []).map(a => ({ title: a.title || 'Audio', url: a.url, source: srcs([a.source])[0] || null })),
      images: (p.images || []).map(im => ({ src: '/' + im.file, caption: im.caption || '', photo: String(im.file).startsWith('photos/'), portrait: !!im.portrait, source: srcs([im.source])[0] || null })),
      documents: (documentsByPerson.get(id) || []).map(d => ({
        id: d.id,
        title: d.title,
        subtitle: d.subtitle || '',
        href: '/documents/' + d.id + '/',
        image: '/' + d.image,
      })),
      lifeMapHref: lifeMapIds.has(id) ? '/migrations/?person=' + encodeURIComponent(id) : null,
      bookletHref: '/booklets/person/' + id + '/',
      sources: srcs(used),
      editUrl: config.repoUrl ? config.repoUrl.replace(/\/$/, '') + '/edit/' + (config.branch || 'main') + '/data/people/' + id + '.yaml' : null,
    };
  }

  function front() {
    const generations = Math.max(...main.gen.values()) + 1;
    const fill = s => String(s || '').replace(/\{people\}/g, people.size.toLocaleString('en-US')).replace(/\{generations\}/g, spell(generations));
    const picks = frontPage.stories?.length ? frontPage.stories : stories.slice(0, 3).map(s => ({ story: s.id }));
    const start = frontPage.start?.person || main.ROOTID;
    return {
      greeting: frontPage.greeting || '',
      heading: frontPage.heading || config.title,
      intro: fill(frontPage.intro || config.subtitle),
      start: { href: href(start), treeHref: placement(start).treeHref, label: frontPage.start?.label || 'Start with ' + shortName(people.get(start)) },
      storiesHeading: frontPage.stories_heading || 'A few good ones to begin with',
      stories: picks.map(pick => {
        const st = stories.find(s => s.id === pick.story), who = pick.person || storyPeople(st)[0];
        const text = String(st.text).replace(/\[\[([a-z0-9-]+)\]\]/gi, (_, id) => people.get(id)?.name || id);
        return {
          title: pick.title || st.title, text: pick.text || text.split(/(?<=[.!?])\s/)[0], href: href(who), person: card(who),
          art: pick.art || null, photo: pick.photo ? { src: '/' + pick.photo, alt: pick.photo_alt || '', focus: pick.focus || null } : null,
        };
      }),
      journey: frontPage.journey ? {
        heading: frontPage.journey.heading, intro: frontPage.journey.intro || '',
        stops: frontPage.journey.stops.map(s => ({ ...s, href: href(s.person), who: s.name || shortName(people.get(s.person)) })),
      } : null,
    };
  }

  // One illustrated tree per great-grandparent couple (or single person) named in the branches.
  function couples() {
    const out = [];
    for (const [tree, label] of [[main, config.treeLabel || main.rootFirst + "'s tree"], ...extra.map(t => [t.T, t.label])]) {
      const done = new Set(), ids = tree.branches.map(b => b.person);
      for (const id of ids) {
        if (done.has(id)) continue;
        const mate = ids.find(x => x !== id && !done.has(x) && spouses.get(id)?.has(x));
        const pair = [id, mate].filter(Boolean);
        for (const x of pair) done.add(x);
        const up = x => x ? [people.get(x).parents?.father, people.get(x).parents?.mother] : [undefined, undefined];
        const parents = pair.flatMap(up);
        if (!parents.some(Boolean)) continue;
        const slot = x => x ? card(x) : null;
        const marriage = mate && spouses.get(id).get(mate).marriage;
        out.push({
          slug: pair.join('-and-'), group: label, couple: pair.map(x => card(x)),
          married: marriage ? eventText(marriage) : '',
          parents: parents.map(slot), grandparents: parents.flatMap(up).map(slot),
          relation: [...new Set(pair.map(x => relationIn(tree, x)))].filter(Boolean),
        });
      }
    }
    return out;
  }

  function search() {
    return [...people.values()].map(p => [p.id, p.name, lifespan(p), [p.birth?.place, p.death?.place].filter(Boolean).join(' | '), (p.also_known_as || []).join(' | ')]);
  }

  return { person, front, couples, search };
}

export function validateFrontPage(fp, { people, stories, hasFile, errors }) {
  const at = 'front-page.yaml: ';
  const someone = (where, id) => {
    if (!people.has(id)) errors.push(at + where + ': person "' + id + '" not found');
    else if (people.get(id).living) errors.push(at + where + ': "' + id + '" is living; feature people who have died');
  };
  if (fp.start) someone('start', fp.start.person);
  for (const s of fp.stories || []) {
    if (!stories.some(x => x.id === s.story)) errors.push(at + 'story "' + s.story + '" is not in interesting-history.yaml');
    if (s.person) someone('stories', s.person);
    if (s.photo && !hasFile(s.photo)) errors.push(at + 'photo not found static/' + s.photo);
  }
  if (fp.journey && !fp.journey.stops?.length) errors.push(at + 'journey needs a list of stops');
  for (const s of fp.journey?.stops || []) {
    someone('journey stop ' + s.place, s.person);
    if (!s.place || !Number.isFinite(s.lat) || !Number.isFinite(s.long)) errors.push(at + 'each journey stop needs place, lat and long');
  }
}
