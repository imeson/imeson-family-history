// The one place that reads a family's data.
//
// Everything else (validation, page building, themes, GEDCOM) works on what loadFamily() returns,
// so the storage can change (for example, one database per family line) by replacing this file
// with another that returns the same shape:
//
//   config       site settings: title, root person, branches, extra trees, theme
//   people       Map of id -> person
//   sources      Map of id -> source
//   stories      list of short stories, with [[person-id]] links in the text
//   documents    interactive scans; documentsText is the wording around them
//   chapters     long stories for /stories/
//   placesDoc    places.yaml: map hubs, featured routes, map views and origin rules, or null
//   namesDoc     name rules for this family ({} if it needs none)
//   frontPage    front-page words, featured stories and journey ({} if the family has none yet)
//   aboutHtml    the About page
//   hasFile(f)   whether a photo or record image exists
//   errors, warnings   problems found while reading
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export function loadFamily(root) {
  const errors = [], warnings = [];
  const data = (...p) => path.join(root, 'data', ...p);
  const readYaml = (file, required) => {
    if (!fs.existsSync(data(file))) { if (required) errors.push(file + ': file not found'); return null; }
    try { return YAML.parse(fs.readFileSync(data(file), 'utf8')) || {}; }
    catch (e) { errors.push(file + ': YAML error: ' + e.message); return null; }
  };

  const config = JSON.parse(fs.readFileSync(path.join(root, 'site.config.json'), 'utf8'));

  const people = new Map();
  for (const f of fs.readdirSync(data('people')).filter(f => f.endsWith('.yaml') || f.endsWith('.yml')).sort()) {
    let p;
    try { p = YAML.parse(fs.readFileSync(data('people', f), 'utf8')); }
    catch (e) { errors.push(f + ': YAML error: ' + e.message); continue; }
    if (!p || !p.id) { errors.push(f + ': missing id'); continue; }
    if (p.id + '.yaml' !== f && p.id + '.yml' !== f) warnings.push(f + ': file name does not match id "' + p.id + '"');
    if (people.has(p.id)) errors.push(f + ': duplicate id ' + p.id);
    people.set(p.id, p);
  }

  const sources = new Map();
  for (const s of readYaml('sources.yaml', true)?.sources || []) {
    if (sources.has(s.id)) errors.push('sources.yaml: duplicate id ' + s.id);
    sources.set(s.id, s);
  }

  const storiesDoc = readYaml('interesting-history.yaml', true);
  if (storiesDoc && !Array.isArray(storiesDoc.stories)) errors.push('interesting-history.yaml: missing stories list');
  const stories = Array.isArray(storiesDoc?.stories) ? storiesDoc.stories : [];

  const documentsDoc = readYaml('documents.yaml', false);
  if (documentsDoc && !Array.isArray(documentsDoc.documents)) errors.push('documents.yaml: missing documents list');
  const documents = Array.isArray(documentsDoc?.documents) ? documentsDoc.documents : [];
  const documentsText = documentsDoc?.page || {};

  const chaptersDoc = readYaml('chapters.yaml', false);
  if (chaptersDoc && !Array.isArray(chaptersDoc.chapters)) errors.push('chapters.yaml: missing chapters list');
  const chapters = Array.isArray(chaptersDoc?.chapters) ? chaptersDoc.chapters : [];

  return {
    config, people, sources, stories, documents, documentsText, chapters, errors, warnings,
    placesDoc: readYaml('places.yaml', true),
    namesDoc: readYaml('names.yaml', false) || {},
    frontPage: readYaml('front-page.yaml', false) || {},
    aboutHtml: fs.readFileSync(data('about.html'), 'utf8'),
    hasFile: f => fs.existsSync(path.join(root, 'static', f)),
  };
}
