// Narrative story chapters for /stories/.
import { esc, linkify } from './html.mjs';

export function validateChapters(chapters, { people, documents, sideViews, errors }) {
  const docIds = new Set((documents || []).map(d => d.id));
  const seen = new Set();
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i] || {};
    const where = 'chapters.yaml chapters[' + i + ']' + (ch.id ? ' (' + ch.id + ')' : '');
    if (!ch.id || typeof ch.id !== 'string') { errors.push(where + ': missing id'); continue; }
    if (seen.has(ch.id)) errors.push(where + ': duplicate id "' + ch.id + '"');
    else seen.add(ch.id);
    if (!ch.title) errors.push(where + ': missing title');
    if (!ch.side || !sideViews.includes(ch.side)) errors.push(where + ': side must be one of ' + sideViews.join(', '));
    if (!Array.isArray(ch.body) || !ch.body.length || !ch.body.every(p => typeof p === 'string')) {
      errors.push(where + ': body must be a non-empty list of paragraphs');
    }
    if (!Array.isArray(ch.people) || !ch.people.length) errors.push(where + ': people must list at least one person');
    const refs = new Set(ch.people || []);
    for (const para of ch.body || []) {
      for (const m of String(para).matchAll(/\[\[([a-z0-9-]+)\]\]/gi)) refs.add(m[1]);
    }
    for (const pid of refs) {
      if (!people.has(pid)) errors.push(where + ': person id "' + pid + '" not found');
    }
    for (const did of ch.documents || []) {
      if (!docIds.has(did)) errors.push(where + ': document id "' + did + '" not found in documents.yaml');
    }
    if (ch.hero_document && !docIds.has(ch.hero_document)) {
      errors.push(where + ': hero_document "' + ch.hero_document + '" not found');
    }
  }
}

function linkParagraph(text, people) {
  return esc(text).replace(/\[\[([a-z0-9-]+)\]\]/gi, (_, id) => {
    const p = people.get(id);
    return p ? '<a href="/people/' + esc(id) + '/">' + esc(p.name) + '</a>' : esc(id);
  });
}

export function chapterPageHtml(ch, { people, documents, relationOf, sources, documentsText = {} }) {
  const docsById = new Map((documents || []).map(d => [d.id, d]));
  const featured = (ch.people || []).map(id => {
    const p = people.get(id);
    if (!p) return null;
    return {
      id,
      name: p.name,
      href: '/people/' + id + '/',
      relation: relationOf(id) || null,
    };
  }).filter(Boolean);

  let h = '<main class="story-chapter" data-chapter="' + esc(ch.id) + '">';
  h += '<div class="story-toolbar no-print">';
  h += '<p class="crumbs"><a href="/stories/">Stories</a></p>';
  h += '<button type="button" class="print-btn" data-print>Print / Save PDF</button>';
  h += '</div>';
  h += '<header class="story-head">';
  h += '<p class="hand story-kicker">Family story</p>';
  h += '<h1>' + esc(ch.title) + '</h1>';
  if (ch.dek) h += '<p class="lede">' + esc(ch.dek) + '</p>';
  h += '</header>';

  if (featured.length) {
    h += '<section class="story-who" aria-label="Who is in this story">';
    h += '<h2>Who\'s in this story?</h2>';
    h += '<ul class="story-chips">';
    for (const p of featured) {
      h += '<li><a class="story-chip" href="' + esc(p.href) + '"><b>' + esc(p.name) + '</b>'
        + (p.relation ? '<span>' + esc(p.relation) + '</span>' : '') + '</a></li>';
    }
    h += '</ul></section>';
  }

  if (ch.hero_document && docsById.has(ch.hero_document)) {
    const d = docsById.get(ch.hero_document);
    h += '<aside class="story-doc-promo">';
    h += '<a href="/documents/' + esc(d.id) + '/"><img loading="lazy" src="/' + esc(d.image) + '" alt=""></a>';
    h += '<div><p class="hand">Read the handwriting</p><h2><a href="/documents/' + esc(d.id) + '/">' + esc(d.title) + '</a></h2>';
    h += '<p>' + esc(documentsText.promo || 'Tap the scan to see a typed transcription and a plain-English translation.') + '</p>';
    h += '<p><a class="btn" href="/documents/' + esc(d.id) + '/">Open interactive scan</a></p></div></aside>';
  }

  h += '<article class="story-body">';
  (ch.body || []).forEach((para, i) => {
    const html = linkParagraph(para, people);
    h += i === 0 && /^[\p{L}]/u.test(para) ? '<p class="drop">' + html + '</p>' : '<p>' + html + '</p>';
  });
  h += '</article>';

  if (ch.documents?.length) {
    h += '<section class="story-docs"><h2>Interactive scans in this chapter</h2><ul class="story-doc-list">';
    for (const did of ch.documents) {
      const d = docsById.get(did);
      if (!d) continue;
      h += '<li><a href="/documents/' + esc(d.id) + '/">' + esc(d.title) + '</a>'
        + (d.subtitle ? ' <span class="muted">' + esc(d.subtitle) + '</span>' : '') + '</li>';
    }
    h += '</ul></section>';
  }

  h += '<details class="story-research print-open">';
  h += '<summary>Research notes &amp; primary sources</summary>';
  h += '<div class="story-research-body">';
  if (ch.research_notes?.length) {
    h += '<ul>' + ch.research_notes.map(n => '<li>' + linkify(n) + '</li>').join('') + '</ul>';
  } else {
    h += '<p class="muted">See the linked person pages for full citations.</p>';
  }
  h += '<p class="muted small">Every date and place in this chapter is taken from the person files and sources already on this site. Displayed birth and death dates on person pages were not changed for storytelling.</p>';
  h += '</div></details>';
  h += '</main>';
  return h;
}

export function chaptersIndexHtml(chapters) {
  let h = '<main class="stories-index">';
  h += '<h1>Stories</h1>';
  h += '<p class="lede">Warm, plain-English chapters for family members — who moved where, how they got there, and who went with them. Heavy research notes stay folded at the bottom of each chapter.</p>';
  h += '<div class="story-index-list">';
  for (const ch of chapters) {
    h += '<article class="story-index-card">';
    h += '<h2><a href="/stories/' + esc(ch.id) + '/">' + esc(ch.title) + '</a></h2>';
    if (ch.dek) h += '<p>' + esc(ch.dek) + '</p>';
    h += '<p><a class="btn quiet" href="/stories/' + esc(ch.id) + '/">Read chapter</a></p>';
    h += '</article>';
  }
  h += '</div></main>';
  return h;
}
