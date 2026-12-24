# Imeson & Bellon Family History

A family-history website built from plain YAML files: a front page (`/`), an interactive
zoomable tree (`/tree/`), an illustrated tree for each great-grandparent couple (`/trees/`), a page per person, narrative **Stories** (`/stories/`), interactive primary **Documents** (`/documents/`), an Insights page (first names, surnames, ancestry by nation, military service),
a Migrations map (`/migrations/`, including single-person life journeys), a sources page and a GEDCOM export (`/family.ged`) for genealogy programs.

* **Data:** `data/people/*.yaml` (one per person), `data/sources.yaml` and the family's own text and rules (see CONTRIBUTING.md)
* **Settings:** `site.config.json` (title, start person, the one or two sides of the family, branches)
* **Build:** `npm ci && npm run build` writes static files to `dist/`
* **Preview:** `npm run serve`, then open http://localhost:8788
* **Validate only:** `npm run check`
* **Deploy:** Cloudflare Worker `imeson-family-history` (`wrangler.jsonc`), published at
  https://ancestry.blakeimeson.com; see CONTRIBUTING.md

How to add or correct a person, the confidence labels (C/P/U), the living-people rule and the
deploy steps are all in [CONTRIBUTING.md](CONTRIBUTING.md).

Layout: `scripts/load.mjs` (the only file that reads the family's data), `scripts/build.mjs`
(validation, privacy scrub, tree layout, pages, GEDCOM), `scripts/views.mjs` (turns the data into
plain page descriptions for the theme), `site/themes/` (how the pages look),
`scripts/insights.mjs` (Insights page stats), `scripts/origin.mjs` (origin flags),
`scripts/migrations.mjs` (Migrations hubs/hops), `site/` (tree page template, about page, CSS/JS),
`static/` (copied as is: record crops, favicon, map GeoJSON).

## Themes

`"theme"` in `site.config.json` picks a folder in `site/themes/`. A theme's `theme.mjs` exports
`createTheme(site)`, which returns functions that turn the objects from `scripts/views.mjs` into
HTML; its `assets/` folder is served at `/assets/theme/`. Themes never read data files, so a new
theme needs no change to the data, and a change in how data is stored needs no change to a theme.
`album` (the family album) is the only theme so far. Its fonts are open source; see
`site/themes/album/assets/fonts/LICENSES.txt`.

## Map data

Migrations basemap polygons live in `static/maps/` (Natural Earth / world-atlas / us-atlas,
clipped offline). Regenerate with `npm run prepare-maps` (network once); `npm run build` and
`npm run check` never fetch map data.
