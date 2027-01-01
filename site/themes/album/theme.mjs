// "Family album" theme: a cloth-bound album with linen pages, vines and gold rules.
//
// A theme exports createTheme(site) and returns these functions, each giving back HTML:
//   head, header           pieces for the zoomable tree page, which has its own layout
//   page                   the shell around any page body
//   frontPage, personPage, couplesPage, couplePage   full pages, from the objects in scripts/views.mjs
// It never reads data files. Everything in assets/ is served from /assets/theme/.
import { esc, CONFTXT, CONFMEANS } from '../../../scripts/html.mjs';

const A = '/assets/theme/';
const divider = '<img class="divider" src="' + A + 'divider.svg" alt="">';
// IM Fell English only has curly quotation marks, so straight ones in names must be curled.
const curl = s => String(s ?? '').replace(/(^|[\s([])"/g, '$1\u201c').replace(/"/g, '\u201d').replace(/(^|[\s([])'/g, '$1\u2018').replace(/'/g, '\u2019');
const name = s => esc(curl(s));
const focusStyle = f => f ? ' style="object-position:' + esc(f) + '"' : '';
const word = c => c ? '<span class="sure sure-' + esc(c) + '">' + esc(CONFTXT[c]) + '</span>' : '';
const lines = (...parts) => parts.filter(Boolean).join('');

// The map art is a plain longitude/latitude projection of this window.
const MAP = { west: -126, east: 52, north: 66, south: 21, w: 1600, h: 600 };
const project = s => [(s.long - MAP.west) / (MAP.east - MAP.west) * MAP.w, (MAP.north - s.lat) / (MAP.north - MAP.south) * MAP.h];

// The pedigree art is 1240 x 1215 with eight leafy boughs, four limbs and a trunk.
const BOUGH = i => 99 + 149 * i, LIMB = i => (BOUGH(2 * i) + BOUGH(2 * i + 1)) / 2;

export function createTheme(site) {
  function head({ title, desc = '', extraHead = '', lockZoom = false }) {
    return '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1' + (lockZoom ? ',maximum-scale=1,user-scalable=no' : '') + ',viewport-fit=cover">'
      + '<title>' + esc(title) + '</title><meta name="description" content="' + esc(desc) + '">' + (site.noindex ? '<meta name="robots" content="noindex">' : '')
      + '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'
      + '<link rel="preload" href="' + A + 'fonts/im-fell-english-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>'
      + '<link rel="stylesheet" href="/assets/style.css"><link rel="stylesheet" href="' + A + 'album.css">'
      + '<script src="' + A + 'album.js" defer></script>' + extraHead;
  }

  // On the zoomable tree the search box moves the tree itself, so it keeps the ids tree.js uses.
  function header({ current = '', treeSearch = false } = {}) {
    const [input, list] = treeSearch ? ['q', 'results'] : ['site-q', 'site-results'];
    const searchIcon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="10.5" cy="10.5" r="6.25" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.4 15.4 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    return '<header class="top"><a class="brand" href="/">' + esc(site.title) + '</a>'
      + '<button type="button" class="search-btn" aria-label="Search" aria-expanded="false" aria-controls="site-search">' + searchIcon + '</button>'
      + '<button type="button" class="menu-btn" aria-expanded="false" aria-controls="site-nav">Contents</button>'
      + '<div class="searchbox" id="site-search"><input id="' + input + '" type="search" placeholder="' + (treeSearch ? 'Find someone on the tree' : 'Name, place or year') + '" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="' + list + '" aria-label="' + (treeSearch ? 'Find someone on the tree' : 'Search the family by name, place or year') + '">'
      + '<button type="button" class="search-close" aria-label="Close search">&times;</button>'
      + '<ul id="' + list + '" role="listbox" aria-label="Search results" hidden></ul></div>'
      + '<nav id="site-nav" aria-label="Site">' + site.nav.map(n => '<a href="' + esc(n.href) + '"' + (n.href === current ? ' aria-current="page"' : '') + '>' + esc(n.label) + '</a>').join('') + '</nav></header>';
  }

  function page({ title, body, desc = '', extraHead = '', current = '' }) {
    const corner = ['tl', 'tr', 'bl', 'br'].map(c => '<img class="corner ' + c + '" src="' + A + 'corner.svg" alt="">').join('');
    return '<!doctype html><html lang="en"><head>' + head({ title, desc, extraHead }) + '</head><body class="album">'
      + header({ current }) + '<div class="sheet"><div class="sheet-rule" aria-hidden="true"></div>' + corner + body + '</div>'
      + '<footer class="foot"><span>Every fact keeps its source. <b>C</b> confirmed, <b>P</b> probable, <b>U</b> unproven.</span>'
      + '<span class="foot-links"><a href="/booklets/">Keepsake booklets</a> · <a href="/family.ged">Download GEDCOM</a></span></footer></body></html>';
  }

  const mounted = (inner, cls = '') => '<div class="mount ' + cls + '">' + inner + '<i></i><i></i><i></i><i></i></div>';
  const oval = (p, cls = '') => '<span class="oval ' + cls + '">' + (p?.portrait
    ? '<img loading="lazy" src="' + esc(p.portrait.src) + '" alt=""' + focusStyle(p.portrait.focus) + '>'
    : '<span aria-hidden="true">' + esc(p ? p.initial : '?') + '</span>') + '</span>';

  // ---------- front page ----------
  function storyCard(s) {
    const pic = s.photo ? mounted('<img loading="lazy" src="' + esc(s.photo.src) + '" alt="' + esc(s.photo.alt) + '"' + focusStyle(s.photo.focus) + '>')
      : s.art === 'bread' ? mounted('<img loading="lazy" src="' + A + 'bread.svg" alt="Drawing of a loaf of white bread and a wheat ear">', 'plain')
      : '<div class="story-oval">' + oval(s.person, 'big') + '</div>';
    return '<article class="story-card">' + pic + '<h3><a href="' + esc(s.href) + '">' + name(s.title) + '</a></h3><p>' + name(s.text) + '</p></article>';
  }

  function journey(j) {
    const pts = j.stops.map(project);
    const route = pts.slice(1).map(([x, y], i) => {
      const [x0, y0] = pts[i], d = Math.hypot(x - x0, y - y0);
      return 'M' + x0.toFixed(0) + ' ' + y0.toFixed(0) + 'Q' + ((x + x0) / 2).toFixed(0) + ' ' + ((y + y0) / 2 - d * .27).toFixed(0) + ' ' + x.toFixed(0) + ' ' + y.toFixed(0);
    }).join('');
    const pins = j.stops.map((s, i) => '<div class="pin pin-' + esc(s.label || 'below') + '" style="left:' + (pts[i][0] / MAP.w * 100).toFixed(2) + '%;top:' + (pts[i][1] / MAP.h * 100).toFixed(2) + '%"><b>' + esc(s.place) + '</b><span>' + esc(s.year) + '</span></div>').join('');
    return '<section class="journey">' + divider + '<h2>' + name(j.heading) + '</h2>' + (j.intro ? '<p class="lede">' + esc(j.intro) + '</p>' : '')
      + '<div class="map-frame" tabindex="0" role="group" aria-label="Map of the journey. The stops are listed below it."><div class="map-art" aria-hidden="true"><img loading="lazy" src="' + A + 'map.svg" alt="" width="1600" height="600"><svg viewBox="0 0 1600 600"><path d="' + route + '"/></svg>' + pins + '</div></div>'
      + '<ol class="stops">' + j.stops.map(s => '<li><b>' + esc(s.place) + '</b> <span class="hand">' + esc(s.year) + '</span><p>' + esc(s.text || '') + ' <a href="' + esc(s.href) + '">' + esc(s.who) + '</a></p></li>').join('') + '</ol></section>';
  }

  function frontPage(v, { extraHead = '' } = {}) {
    const heading = name(v.heading).replace(/ &amp; /g, ' <i>&amp;</i> ');
    return page({
      title: site.title, desc: site.subtitle, extraHead, current: '/',
      body: '<main class="front"><section class="hero"><div>'
        + (v.greeting ? '<p class="hand greeting">' + esc(v.greeting) + '</p>' : '') + '<h1>' + heading + '</h1>' + divider
        + '<p class="intro">' + esc(v.intro) + '</p><p class="buttons"><a class="btn" href="' + esc(v.start.href) + '">' + esc(v.start.label) + '</a><a class="btn quiet" href="' + esc(v.start.treeHref) + '">Climb the tree</a></p></div>'
        + '<img class="hero-tree" src="' + A + 'tree-hero.svg" alt="Illustration of a leafy tree with deep roots"></section>'
        + (v.stories.length ? '<section><h2>' + esc(v.storiesHeading) + '</h2><div class="story-row">' + v.stories.map(storyCard).join('') + '</div></section>' : '')
        + (v.journey ? journey(v.journey) : '') + '</main>',
    });
  }

  // ---------- person page ----------
  const srcTitle = s => s.url ? '<a href="' + esc(s.url) + '" rel="noopener">' + esc(s.title) + '</a>' : esc(s.title);
  const srcLinks = list => list.map(s => '<li>' + srcTitle(s) + '</li>').join('');

  // Click a row to see what "confirmed" or "probable" means here and which records it rests on.
  function evidenceRow(e) {
    return '<details class="ev" name="evidence"><summary><span class="ev-label">' + esc(e.label) + '</span><span class="ev-text">' + (name(e.text) || '<span class="muted">Not recorded</span>') + '</span>' + word(e.confidence) + '</summary>'
      + '<div class="ev-panel">' + (e.confidence ? '<p><b>' + esc(CONFTXT[e.confidence]) + '.</b> ' + esc(CONFMEANS[e.confidence]) + '</p>' : '<p>No confidence has been set for this one yet.</p>')
      + (e.sources.length ? '<p class="ev-from">This rests on:</p><ul>' + srcLinks(e.sources) + '</ul>' : '<p class="muted">No source is attached to this one yet.</p>') + '</div></details>';
  }

  const kin = p => '<li><a href="' + esc(p.href) + '">' + oval(p) + '<b>' + name(p.name) + '</b></a><span>' + esc([p.role, p.lifespan].filter(Boolean).join(', ')) + '</span></li>';
  const relative = p => '<li><a href="' + esc(p.href) + '">' + name(p.name) + '</a>' + (p.lifespan ? ' <span class="muted">' + esc(p.lifespan) + '</span>' : '') + (p.confidence && p.confidence !== 'C' ? ' ' + word(p.confidence) : '') + (p.note ? ' <span class="muted">(' + esc(p.note) + ')</span>' : '') + '</li>';
  const block = (title, inner, cls = '') => inner ? '<section' + (cls ? ' class="' + cls + '"' : '') + '><h2>' + title + '</h2>' + inner + '</section>' : '';

  function personPage(p) {
    const close = [...p.parents.map(x => ({ ...x, role: 'parent' })), ...p.spouses.filter(s => s.card).map(s => ({ ...s.card, role: 'spouse' }))];
    const noPage = p.spouses.filter(s => !s.card);
    const dropCap = html => /^[\p{L}]/u.test(html) ? '<p class="drop">' + html + '</p>' : '<p>' + html + '</p>';
    const told = p.story ? '<div class="told">' + p.story.map((x, i) => i ? '<p>' + x + '</p>' : dropCap(x)).join('') + '</div>'
      : p.stories.map(s => '<div class="told"><h2>' + name(s.title) + '</h2><p>' + s.html + '</p></div>').join('');
    const portrait = p.portrait
      ? '<figure class="portrait">' + mounted('<img src="' + esc(p.portrait.src) + '" alt="' + esc(p.portrait.caption) + '"' + focusStyle(p.portrait.focus) + '>') + '</figure>'
      : '<div class="portrait none">' + oval(p, 'huge') + '</div>';

    const left = '<div class="page-left">' + portrait
      + (close.length ? '<ul class="kin">' + close.map(kin).join('') + '</ul>' : '')
      + (p.parents.length ? '' : '<p class="muted center">Parents not identified yet.</p>')
      + (noPage.length ? '<p class="center">' + noPage.map(s => 'Spouse: ' + esc(s.name) + (s.confidence ? ' ' + word(s.confidence) : '') + (s.note ? ' <span class="muted">' + esc(s.note) + '</span>' : '')).join('<br>') + '</p>' : '')
      + (p.children.length ? '<section class="folk"><h2>' + name(p.childCount) + '</h2><ul>' + p.children.map(relative).join('') + '</ul></section>' : '')
      + (p.siblings.length ? '<section class="folk"><h2>Brothers and sisters</h2><ul>' + p.siblings.map(relative).join('') + '</ul></section>' : '')
      + '</div>';

    const crumbBits = [
      '<a href="' + esc(p.treeHref) + '">Show on tree</a>',
      ...p.openTrees.map(t => '<a href="' + esc(t.href) + '">Open ' + esc(t.label) + '</a>'),
      p.lifeMapHref ? '<a href="' + esc(p.lifeMapHref) + '">View life map</a>' : '',
      p.bookletHref ? '<a href="' + esc(p.bookletHref) + '">Open booklet</a>' : '',
      '<button type="button" class="print-btn crumb-btn no-print" data-print>Print / Save PDF</button>',
    ].filter(Boolean);
    const right = '<div class="page-right"><div class="person-head"><div><h1>' + name(p.name) + '</h1><p class="sub">'
      + [esc(p.lifespan), p.relation ? esc(p.relation) : '', p.branch ? '<span class="branch"><i style="background:' + esc(p.branch.color) + '"></i>' + esc(p.branch.label) + ' line</span>' : ''].filter(Boolean).join('<br>') + '</p></div>'
      + (p.confidence ? '<div class="seal seal-' + esc(p.confidence) + '" title="' + esc(CONFMEANS[p.confidence]) + '"><span>Overall</span><b>' + esc(CONFTXT[p.confidence]) + '</b></div>' : '') + '</div>'
      + '<p class="crumbs">' + crumbBits.join(' ') + (p.inTree ? '' : ' <span class="muted">(not drawn on the tree; use the links on this page)</span>') + '</p>'
      + divider
      + (p.living ? '<p class="living">Living: names, places and years only.</p>' : '')
      + told
      + (p.documents?.length ? '<section class="person-docs"><h2>Interactive documents</h2><div class="doc-previews">'
        + p.documents.map(d => '<a class="doc-preview" href="' + esc(d.href) + '"><img loading="lazy" src="' + esc(d.image) + '" alt=""><span><b>' + name(d.title) + '</b>'
          + (d.subtitle ? '<span class="muted">' + esc(d.subtitle) + '</span>' : '') + '</span></a>').join('')
        + '</div></section>' : '')
      + '<section class="evidence"><h2>How sure are we?</h2>' + (p.evidence.length ? '<p class="muted hint">Click a line to see the records behind it.</p>' + p.evidence.map(evidenceRow).join('') : '<p class="muted">No dates or places recorded yet.</p>') + '</section>'
      + (p.origin ? '<p class="origin-line"><b>Origin:</b> ' + p.origin.flagHtml + ' ' + esc(p.origin.label) + ' ' + word(p.origin.confidence) + ' <span class="muted">' + esc(p.origin.reason) + '</span></p>' : '')
      + (p.alsoKnownAs.length ? '<p class="aka"><b>Also recorded as:</b> ' + p.alsoKnownAs.map(esc).join('; ') + '</p>' : '')
      + '</div>';

    const pics = p.images.filter(im => !im.portrait || im.source || im.caption);
    const below = lines(
      block('Where the records disagree', p.conflicts.length ? '<ul>' + p.conflicts.map(x => '<li>' + x + '</li>').join('') + '</ul>' : '', 'slip print-open'),
      block('Still looking for', p.questions.length ? '<ul>' + p.questions.map(x => '<li>' + x + '</li>').join('') + '</ul>' : '', 'slip print-open'),
      block('Notes', p.notesHtml ? '<p class="story">' + p.notesHtml + '</p>' : ''),
      block('Audio', p.audio.map(a => '<div class="audio"><p><b>' + esc(a.title) + '</b>' + (a.source ? ' <a href="' + esc(a.source.url) + '" rel="noopener">Source</a>' : '') + '</p>' + (a.url ? '<audio controls preload="none" src="' + esc(a.url) + '"></audio><p class="muted small"><a href="' + esc(a.url) + '" rel="noopener">Open audio file</a></p>' : '') + '</div>').join('')),
      block(p.images.some(im => im.photo) ? 'Photos and records' : 'Records', pics.length ? '<div class="scraps">' + pics.map(im => '<figure class="' + (im.photo ? 'photo' : 'record') + '"><a href="' + esc(im.src) + '"><img loading="lazy" src="' + esc(im.src) + '" alt="' + esc(im.caption) + '"></a><figcaption>' + esc(im.caption) + (im.source ? ' <a href="' + esc(im.source.url) + '" rel="noopener">Source</a>' : '') + '</figcaption></figure>').join('') + '</div>' : ''),
      block('Where this came from', p.sources.length ? '<ol class="srclist">' + p.sources.map(s => '<li>' + srcTitle(s) + ' <a class="muted srcid" href="/sources/#' + esc(s.id) + '">' + esc(s.id) + '</a></li>').join('') + '</ol>' : '<p class="muted">No sources yet.</p>'),
    );
    return page({
      title: p.name + ' | ' + site.title, desc: [p.name, p.lifespan].filter(Boolean).join(' '),
      body: '<main class="person"><div class="spread">' + left + right + '</div><div class="below">' + below
        + '<p class="edit no-print">' + (p.editUrl ? '<a href="' + esc(p.editUrl) + '">Suggest a correction to this person</a>' : 'Data file: <code>data/people/' + esc(p.id) + '.yaml</code>') + '</p></div></main>',
    });
  }

  // ---------- illustrated couple trees ----------
  const plate = (p, x, y, cls) => {
    const inner = oval(p) + '<span class="plate-name"><b>' + (p ? name(p.short) : 'Not found yet') + '</b>' + (p?.lifespan ? '<span>' + esc(p.lifespan) + '</span>' : '') + '</span>';
    const at = ' style="--x:' + x + 'px;--y:' + y + 'px"';
    return p ? '<a class="plate ' + cls + '"' + at + ' href="' + esc(p.href) + '">' + inner + '</a>' : '<div class="plate missing ' + cls + '"' + at + '>' + inner + '</div>';
  };
  const coupleName = c => c.couple.map(p => p.short).join(' & ');

  // A photo of the two of them together goes in one wide frame.
  function coupleFrames({ couple: [a, b] }, cls) {
    if (!b || !a.portrait || a.portrait.src !== b.portrait?.src) return [a, b].filter(Boolean).map(p => oval(p, cls)).join('');
    const xs = [a, b].map(p => parseFloat(p.portrait.focus)).filter(Number.isFinite);
    return oval({ portrait: { src: a.portrait.src, focus: xs.length === 2 ? (xs[0] + xs[1]) / 2 + '% 50%' : null } }, 'pair');
  }

  function couplePage(c) {
    // One person alone uses the middle of the tree.
    const l0 = c.couple.length === 1 ? 1 : 0, b0 = l0 * 2;
    const frames = coupleFrames(c, 'mid');
    const names = c.couple.map(p => '<a href="' + esc(p.href) + '">' + name(p.short) + '</a>').join(' &amp; ');
    return page({
      title: coupleName(c) + ' | ' + site.title, desc: 'The parents and grandparents of ' + coupleName(c), current: '/trees/',
      body: '<main class="couple-page"><h1>' + name(coupleName(c)) + '</h1><p class="lede">Parents on the boughs, grandparents up in the leaves.</p>'
        + '<div class="pedigree-scroll"><div class="pedigree"><img class="pedigree-art" src="' + A + 'tree-pedigree.svg" alt="" width="1240" height="1215">'
        + '<div class="couple"><div class="frames">' + frames + '</div><div class="plate-name"><b>' + names + '</b>' + (c.married ? '<span>Married ' + esc(c.married) + '</span>' : '') + '</div></div>'
        + '<h2 class="tier">Parents</h2><div class="tier-row">' + c.parents.map((p, i) => plate(p, LIMB(i + l0), 462, 'limb')).join('') + '</div>'
        + '<h2 class="tier">Grandparents</h2><div class="tier-row">' + c.grandparents.map((p, i) => plate(p, BOUGH(i + b0), 150, 'bough')).join('') + '</div>'
        + '</div></div><p class="center">No photo yet? The frame holds their initial until someone in the family finds one.</p><p class="center"><a href="/trees/">All the couples</a></p></main>',
    });
  }

  function couplesPage(list) {
    const groups = [...new Set(list.map(c => c.group))];
    const roots = (site.coupleRoots || []).filter(Boolean);
    const whose = roots.length >= 2
      ? esc(roots[0]) + '\u2019s and ' + esc(roots[1]) + '\u2019s'
      : roots.length === 1 ? esc(roots[0]) + '\u2019s' : 'the family\u2019s';
    const lede = 'One page for each of ' + whose + ' great-grandparent couples, showing that couple with their own parents and grandparents. To see everyone at once, <a href="/tree/">open the full tree</a>.';
    return page({
      title: 'Couples | ' + site.title, desc: 'An illustrated tree for each great-grandparent couple', current: '/trees/',
      body: '<main class="couples"><h1>Great-grandparent couples</h1><p class="lede">' + lede + '</p>'
        + groups.map(g => '<section><h2>' + name(g) + '</h2><ul class="couple-list">' + list.filter(c => c.group === g).map(c => '<li><a href="/trees/' + esc(c.slug) + '/"><span class="frames">' + coupleFrames(c) + '</span><b>' + name(coupleName(c)) + '</b></a>' + (c.married ? '<span class="muted">Married ' + esc(c.married) + '</span>' : '') + '</li>').join('') + '</ul></section>').join('') + '</main>',
    });
  }

  return { head, header, page, frontPage, personPage, couplesPage, couplePage };
}
