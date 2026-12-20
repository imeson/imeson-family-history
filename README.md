# Imeson & Bellon Family History

A family-history website built from plain YAML files: an interactive zoomable tree (home page),
a page per person, an Insights page (first names, surnames, ancestry by nation, military service),
a Migrations map (`/migrations/`), a sources page and a GEDCOM export (`/family.ged`) for genealogy programs.

* **Data:** `data/people/*.yaml` (one per person) and `data/sources.yaml`
* **Build:** `npm ci && npm run build` writes static files to `dist/`
* **Preview:** `npm run serve`, then open http://localhost:8788
* **Validate only:** `npm run check`
* **Deploy:** Cloudflare Worker `imeson-family-history` (`wrangler.jsonc`), published at
  https://ancestry.blakeimeson.com; see CONTRIBUTING.md

How to add or correct a person, the confidence labels (C/P/U), the living-people rule and the
deploy steps are all in [CONTRIBUTING.md](CONTRIBUTING.md).

Layout: `scripts/build.mjs` (validation, privacy scrub, tree layout, pages, GEDCOM),
`scripts/insights.mjs` (Insights page stats), `scripts/origin.mjs` (origin flags),
`scripts/migrations.mjs` (Migrations hubs/hops), `site/` (tree page template, about page, CSS/JS),
`static/` (copied as is: record crops, favicon, map GeoJSON).

Migrations basemap polygons live in `static/maps/` (Natural Earth / world-atlas / us-atlas,
clipped offline). Regenerate with `npm run prepare-maps` (network once); `npm run build` and
`npm run check` never fetch map data.
