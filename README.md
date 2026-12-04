# Rands on the Ground

An interactive map of government projects in Limpopo, South Africa. It starts with all 45 wards of Polokwane Municipality; other municipalities follow. It shows each project's status, its budget per year (original vs adjusted), whether money was added or cut, and who built it. The Sebayeng/Dikgale cluster (wards 24 and 29 to 33) has the most detail: every project there was traced through budgets, IDPs and performance reports.

For how the map works, where the data comes from and when it is updated, see [docs/how-it-works.md](docs/how-it-works.md).

The map is a static site: HTML, CSS and JavaScript on the [Google Maps JavaScript API](https://developers.google.com/maps/documentation/javascript). It has no backend and no build step. You can switch between road, satellite (hybrid) and terrain views on the map.

## Set up a Google Maps API key

1. In [Google Cloud Console](https://console.cloud.google.com/), create or pick a project and enable billing. The Maps JavaScript API has a monthly free allowance that a small site like this stays inside.
2. Enable **Maps JavaScript API** for the project.
3. Under **APIs & Services > Credentials**, create an API key. Restrict it to **HTTP referrers** (for example `http://localhost:9090/*` and your live site address) and to the Maps JavaScript API only.
4. Copy the config template and add the key:

   ```bash
   cp config.example.js config.js
   ```

   Then set `apiKey` in `config.js`. `config.js` is in `.gitignore`.

5. Optional: create a map ID under **Map Management** and set `mapId`. Without one, the page uses Google's `DEMO_MAP_ID`, which is fine for testing.

Without a key, the page uses a free map instead: [Leaflet](https://leafletjs.com/) with OpenStreetMap street tiles and Esri satellite imagery. You can switch between the two on the map. It shows the same pins and filters as the Google version.

## Run it locally

You can open `index.html` directly: the data files are scripts (`data/munis.js`, `data/m/*.js`), so it works from `file://`. Google Maps may refuse a `file://` page if your key has referrer restrictions, so a local server is still the most reliable way:

```bash
cd rands-on-the-ground
python3 -m http.server 9090
```

Then open http://localhost:9090 (landing page) or http://localhost:9090/map.html (the map).

## Project layout

```
index.html              landing page: search, headline figures, municipalities (old ?p= links forward to map.html)
map.html                the map and project list
shared.js               labels, budget years and money rules used by both pages
landing.js              landing page search and figures
answers.js              smart answers to questions ("Is money well spent in Ga-Dikgale?"), written from the data by rules, no AI or server
config.example.js       template for config.js (API key, map ID, map type)
style.css               styles (light and dark mode)
app.js                  map, filters, list and detail panel
data/projects.csv       one row per project (edit this)
data/budget_lines.csv   one row per budget year or funding source (edit this)
data/municipalities.csv Limpopo's 22 local municipalities: code (MDB, e.g. LIM354), name, district, live/coming, budget years
data/projects.json      every project in one file (generated)
data/munis.js           list of municipalities and which projects each has; every page loads it (generated)
data/m/<code>.js        one municipality's projects, as a script (generated)
data/m/<code>.wards.js  its ward boundaries (generated)
data/m/<code>.details.js its history, sources, awards, spending, reasons and people; loaded when needed (generated)
data/history.csv        what each budget or plan document said about each project, over time (optional)
data/routes.geojson     road lines for road projects, from OpenStreetMap (optional)
data/wards/<code>.geojson ward boundaries per municipality (Municipal Demarcation Board; property "ward")
data/clusters.csv       each municipality's clusters and the wards in each (municipality,cluster,wards,source)
data/excluded.csv       projects checked and left out, with the reason (not shown on the map)
tools/build_data.py     checks the CSVs and builds every generated data file
```

## Add a municipality

1. In `data/municipalities.csv`, set its `status` to `live` and fill in `fy` (the budget year the totals show) and `change_fy` (the year whose adjustments budget gives "added" and "cut").
2. Add its ward boundaries as `data/wards/<code>.geojson`, one feature per ward with a `ward` number property (Municipal Demarcation Board data).
3. Add its projects to `data/projects.csv` with its code in the `municipality` column. Project ids must be unique across all municipalities, so start them with a short prefix (for example `lnm-` for Lepelle-Nkumpi).
4. Optional: its clusters in `data/clusters.csv` and councillors in `data/councillors.csv`, both with the `municipality` column.
5. Run `python3 tools/build_data.py`. The landing page, search, answers and the map switcher pick it up.

The map shows one municipality at a time: `map.html?m=LIM354`. Links without `m` open the municipality of the linked project, or the default one.

## Add or change projects

1. Edit `data/projects.csv` and `data/budget_lines.csv` in a spreadsheet or text editor.
2. Rebuild the JSON:

   ```bash
   python3 tools/build_data.py
   ```

3. Reload the page.

The script also checks each pin against the ward boundaries and prints a warning when a pin falls outside the ward given in the `ward` column.

The script stops with a line number if a row has a problem, such as an unknown status, a non-numeric amount, or a budget line pointing at a project id that does not exist.

### projects.csv columns

| Column | Notes |
| --- | --- |
| `id` | Unique, no spaces, e.g. `road-titibe-makgoba` |
| `name` | Full project name as it appears in the budget |
| `short` | Short label shown on the map (optional) |
| `sector` | Water, Roads, Bridges, Sport, Housing, and so on |
| `status` | `complete`, `in_progress`, `funded`, `deferred` or `planned` |
| `status_note` | Free text, e.g. "64% complete, June 2024" |
| `progress` | Percentage complete, e.g. `64%`. Shows as a progress bar (optional) |
| `due` | Planned completion, e.g. `2024-07` (optional) |
| `data_issue` | Problem with the source figures. Shows a "Figures disputed" badge (optional) |
| `implementer` | Municipality, CoGHSTA, RAL, Department of Health, and so on |
| `contractor` | Company appointed to build it, as named in the source. Several: separate with `;` (optional) |
| `consultant` | Design or supervision consultant, same format (optional) |
| `contract_note` | Contract reference, award date, value with VAT basis, and source page (optional) |
| `level` | Level of government: `municipal`, `district`, `provincial` or `national` |
| `ward`, `village` | Location description |
| `lat`, `lon` | Decimal degrees. Leave both empty if unknown; the project still shows in the list |
| `pin` | How exact the pin is: `site` (the project site), `village` (village centre, site unknown; shows a halo) or `route` (the project has a line in `routes.geojson`). Empty means `site`. A project with no `lat`/`lon` and exactly one ward gets a `ward` pin from the build script: a point inside that ward, shown with a dashed ring |
| `note` | Free text |
| `sources` | `Label \| URL`, with several separated by `;` |

### budget_lines.csv columns

| Column | Notes |
| --- | --- |
| `project_id` | Must match an `id` in projects.csv |
| `fy` | Financial year, e.g. `2025/26` |
| `original` | Original budget in rands, excluding VAT |
| `adjusted` | Adjusted budget. Leave empty for planned future years |
| `label` | Funding source, e.g. `IUDG`, `CRR`, `RBIG` |

### routes.geojson

A GeoJSON FeatureCollection with one feature per road project. Each feature has a `LineString` or `MultiLineString` geometry and these properties:

| Property | Notes |
| --- | --- |
| `project_id` | Must match an `id` in projects.csv |
| `source` | Where the line comes from, e.g. OpenStreetMap way ids |
| `note` | How the road was identified and which section is drawn. Shows in the detail panel |

The map draws the line in the project's status colour. If the project has no `lat` and `lon`, the build script puts its pin on the middle of the line.

### history.csv columns

| Column | Notes |
| --- | --- |
| `project_id` | Must match an `id` in projects.csv |
| `date` | When the document was published, `YYYY-MM` |
| `document` | Short name, e.g. `Final IDP 2025/26` |
| `fy` | Financial year the amount is for |
| `amount` | Rands. Leave empty for a progress-only entry |
| `vat` | `excl`, `incl` or `not stated` |
| `progress` | Progress the document reports, e.g. `64%` |
| `note` | Funding source, page reference, and so on |

The detail panel lists these entries by date and marks with ▲ or ▼ when a year's figure went up or down from the previous document.

A project can have several lines for the same year when it has more than one funding source. The map compares the sum of original amounts against the sum of adjusted amounts to decide whether money was added or cut.

## Cache

`tools/build_data.py` stamps `?v=<hash>` on the CSS, script and data files in `index.html`. Browsers then fetch new copies after each change instead of mixing an old `app.js` with new data. Run the build script before every commit.

## Links and downloads

The address keeps the open project and the filters, so you can share a view:

| Parameter | Example |
| --- | --- |
| `p` | `?p=road-titibe-makgoba` opens one project |
| `q` | `?q=Titibe` searches |
| `status` | `?status=deferred,funded` |
| `sector`, `ward`, `level`, `money` | `?ward=32&money=cut` |
| `cluster` | `?cluster=Sebayeng/Dikgale` shows one cluster |
| `contractor` | `?contractor=Makeyise Trading and Projects` |
| `sort` | `?sort=budget`, `added`, `cut` or `recent` (default: name) |
| `shade` | `?shade=1` shades the wards by 2025/26 budget |
| `theme` | `?theme=clean`, `editorial` or `civic` |
| `mode` | `?mode=dark` or `light` |
| `view` | `?view=analytics` opens cluster comparison table directly |

The page features an in-app **Theme Picker** and **Dark/Light Mode toggle** in the top bar. You can toggle between **Compact view** and **Full overview** on the header, click tally cards to filter, press `/` to instantly focus search, and use the mobile tab bar for fast switching between Map, Projects and Analytics on phones.

The detail panel has a **Copy link to this project** button. **Download CSV** saves the projects that match the current filters, with their headline figure, budget change, budget lines, link and sources.

## Phones & Mobile View

On mobile phones, a bottom navigation bar allows instantaneous switching between **Map**, **Projects (with live count)**, and **Analytics**. On touch screens the free map starts locked, so a swipe over it scrolls the page and pins can still be tapped. **Move map** unlocks dragging and pinch zoom; **Done** locks it again. Google Maps does the same with `gestureHandling: "cooperative"` (two fingers to move).

## Where the money goes

The table above the map gives each cluster's 2026/27 budget, its 2025/26 budget, and the money added and cut at the 2025/26 mid-year adjustment, for the projects that match the current filters. A year's budget is the adjusted amount where the adjustments budget gives one, otherwise the original. The two years are `FY` and `CHANGE_FY` at the top of `app.js`; move `CHANGE_FY` on when the next adjustments budget is in the data. A project in several wards is split equally between them, so cluster totals add up to the municipal total. **Shade wards by budget** colours the map the same way.

## Link preview

`og.jpg` (1200 × 630) is the image WhatsApp, Facebook and others show when the link is shared, set by the `og:` tags in `index.html`. It has no figures in it, so it does not go out of date.

## Deploy

Any static host works. Copy the folder as-is:

Put a `config.js` with your key next to `index.html` on the host, and add the host's address to the key's allowed referrers.

- **GitHub Pages:** push to a repository and enable Pages on the main branch.
- **Azure Static Web Apps or Blob Storage static website:** upload the folder contents.
- **Netlify or Cloudflare Pages:** drag the folder into the dashboard.

## Data notes

- Amounts come from Polokwane Municipality budget documents and are in rands, excluding VAT.
- Some pins mark only the ward (dashed ring), because the budget gives a ward but no site.
- Some pins mark the village rather than the exact site. The project's `note` says when this applies.
- Google Maps usage is billed per map load above the free allowance. Restrict the API key to your site's address so other sites cannot use it.
