# Contributing to the family history

Thank you for helping. You do not need to be a programmer. Everything on the site is
built from plain text files in the `data/` folder, and you can edit them in the GitHub
website.

## How the data is laid out

| What | Where |
|---|---|
| One file per person | `data/people/<id>.yaml` (for example `data/people/roger-imeson.yaml`) |
| Every source (record, obituary, census, book, website) | `data/sources.yaml` |
| Place hubs, featured routes and zoom buttons for the Migrations map; places that count as an origin for this family | `data/places.yaml` |
| Surname spellings, farm names and other name rules | `data/names.yaml` |
| The About page | `data/about.html` |
| Front page: greeting, featured stories, journey map | `data/front-page.yaml` |
| Interactive primary-document scans (tap-to-read) | `data/documents.yaml` + crops in `static/records/` |
| Narrative story chapters for family readers | `data/chapters.yaml` |
| Small images of key records | `static/records/` |
| Site title, start person, the two sides of the family (`a` and `b`), family-line colours | `site.config.json` |

Nothing about one particular family belongs in `scripts/` or `site/`. If a page needs a family's
name, place or wording, put it in `data/` or `site.config.json` and read it from there.

The **id** is the file name without `.yaml`. It never changes once it exists, because other
people's files point to it (for example `father: roger-imeson`). Use lower case and dashes,
and add a birth year if two people share a name (`erik-eriksson-witik-1753`).

## Confidence labels

Every fact can carry `confidence:`

* **C (confirmed)**: two or more independent sources agree, or an official record plus an obituary.
* **P (probable)**: one compiled tree, or a strong circumstantial match.
* **U (unproven)**: family-provided only, or a weak or conflicting source.

If sources disagree, do not pick a side silently. Add an entry under `conflicts:`. If
something still needs looking up, add it under `open_questions:`.

## Correct something about a person

1. Open the person's page on the site and click **Suggest a correction to this person**, or open
   `data/people/<id>.yaml` on GitHub and click the pencil icon.
2. Change the text. Keep the indentation (two spaces) as it is.
3. If you have a source, add it to `data/sources.yaml` (see below) and list its id under
   the fact's `sources:`.
4. At the bottom, choose **Create a new branch and start a pull request**. Say briefly what you
   changed and how you know.

## Add a new person

Copy this into a new file `data/people/<new-id>.yaml` and fill in what you know. Leave out
any line you do not know. Do not write "unknown".

```yaml
# Person file. Edit freely; see CONTRIBUTING.md. Confidence: C = confirmed, P = probable, U = unverified.
id: mary-example
name: Mary (Smith) Example        # birth surname in brackets, then married surname
sex: F                            # M, F or U
living: false                     # true for anyone who may still be alive (see below)
confidence: P                     # how sure we are this person is who we say
also_known_as:
  - Maria Example
birth:
  date: 12 Mar 1880               # "12 Mar 1880", "Mar 1880", "1880", "about 1880"
  place: Ishpeming, Marquette Co., Michigan
  confidence: C
  sources: [fs-XXXX-XXX]
death:
  date: 1950
  place: Negaunee, Michigan
  confidence: P
  sources: [fag-123456]
parents:
  father: john-smith              # ids of other person files
  mother: anna-jones
  confidence: P
spouses:
  - person: joseph-example         # id, or use "name:" for a spouse without their own page
    marriage:
      date: 1901
      place: Negaunee, Michigan
      confidence: P
      sources: [fs-XXXX-XXX]
facts:
  - type: Immigration
    text: Arrived 1893 per the 1900 census.
    confidence: P
    sources: [census1900-ed125]
conflicts:
  - Birth year 1880 (baptism) vs 1882 (1910 census).
open_questions:
  - Find the marriage record.
notes: Free text.
sources: [fag-123456]             # general sources for the person
```

Then add the new id to the right relatives: put it as `father:` or `mother:` in each
child's file. Children, siblings and spouse links are worked out automatically. A spouse
listed on one side appears on both pages.

## Add a source

Add an entry to `data/sources.yaml`:

```yaml
  - id: fag-123456
    title: "Find a Grave: Mary Example (1880-1950)"
    url: https://www.findagrave.com/memorial/123456
    type: grave
```

Use a short, stable id. Common types are `record`, `image`, `index`, `census`, `grave`,
`obituary`, `tree`, `book`, `article` and `web`. Every source should have a URL that
anyone can open.

## Military service (optional)

People with a `facts` entry of `type: Military` appear automatically on the Insights
page under Military & conflicts. Add a short `military.conflict` label for the
parentheses on that page (otherwise the fact text is used):

```yaml
facts:
  - type: Military
    text: US Navy, WWII.
    confidence: C
    sources: [gbuff-george]
military:
  conflict: World War II — US Navy
```

For possible or historical service that is not a `Military` fact (militia, compulsory
service, a weak identification):

```yaml
military:
  possible: true
  conflict: surgeon and militia major in Quebec
  note: identification is weak/probable   # optional
```

`possible: true` puts the person in the Possible / historical list. Do not add a
`military` block for living people: the Insights page omits them.

## Tell someone's story (optional)

Add `story:` to a person to open their page with a few paragraphs in plain words. Only say what the
facts on the page support, and say "the family says" for memories. `[[person-id]]` makes a link.

```yaml
story:
  - John was the son of a German estate administrator in the Crimea.
  - In the winter of 1893 he and [[maria-hildenbrand]] packed up five children and left.
```

Without a `story:`, the page uses any entries in `data/interesting-history.yaml` that name the
person. A portrait can carry `focus: 62% 60%` to say which part of the picture to keep when it is
cropped to a frame.

## Living people (privacy rule)

Set `living: true` for anyone who is or may still be alive. For living people the site
shows **names, places and years only**:

* Write dates as a year (`date: "1960"`), never a day and month.
* Places such as a town and state are fine.
* **Never** add a street address, phone number, email address or any other contact detail,
  for anyone, living or not.

The build enforces this as a second line of defence. Any full date on a living person, or on
a marriage involving a living person, is cut to the year on the site, in `family.ged` and in
`data/people.json`. `npm run check` warns if a living person's file contains a full date,
so the file itself can be fixed. When someone dies and the family is happy to share, set
`living: false` and add the full dates.

## Check your change

Pull requests are checked automatically by GitHub Actions. To check on your own computer
(needs Node.js 20 or newer):

```sh
npm ci
npm run check     # validates ids, links between people, sources and confidence labels
npm run build     # writes the site to dist/
npm run serve     # opens it at http://localhost:8788
```

## Images of records

Put small crops (JPEG, under about 300 KB each) in `static/records/` and list them on the
person:

```yaml
images:
  - file: records/1898-marriage-left.jpg
    caption: 1898 Ishpeming marriage register, row 201
    source: fs-img-marr-1898
```

Keep full-page scans out of the repository. Link to them through a source URL instead.

## Deploying (Cloudflare Workers)

The site is plain static files in `dist/`, served by a Cloudflare Worker with static assets
(`wrangler.jsonc`). It is published at https://ancestry.blakeimeson.com (Worker name
`imeson-family-history`).

**One-time setup (Workers Builds, deploys on every merge):**

1. In the Cloudflare dashboard go to **Workers & Pages → Create → Import a repository** and
   pick this GitHub repository.
2. Settings:
   * Project/Worker name: `imeson-family-history` (must match `name` in `wrangler.jsonc`)
   * Production branch: `main`
   * Build command: leave blank (`wrangler.jsonc` runs `npm run build` before each deploy and preview)
   * Deploy command: `npx wrangler deploy`
   * Non-production branch deploy command: `npx wrangler preview`
   * Root directory: `/` (leave blank)
   * Environment variable (optional): `NODE_VERSION=22`
3. After the first deploy, open the Worker → **Settings → Domains & Routes → Add → Custom
   domain**, and enter the domain or subdomain (for this site: `ancestry.blakeimeson.com`).
   The domain's DNS must be on Cloudflare. Instead of step 3, you can uncomment the
   `routes` block in `wrangler.jsonc` with the domain filled in.

**Manual deploy from a computer:**

```sh
npm ci
npx wrangler login
npm run deploy        # build + wrangler deploy
```

Search engines are kept out by default (`"allowIndexing": false` in `site.config.json`
writes a disallow-all `robots.txt` and `noindex` tags). Set it to `true` to allow indexing.
Set `repoUrl` in `site.config.json` to the GitHub URL so person pages get an
"Suggest a correction to this person" link that opens the file in GitHub's editor.
