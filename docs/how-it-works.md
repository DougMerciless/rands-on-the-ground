# How the map works, where the data comes from, and when we update it

Live site: https://dougmerciless.github.io/rands-on-the-ground/

This page is for people who want to understand, check or help with the map. For column definitions and URL parameters, see the [README](../README.md).

## What the map is

The map shows government projects in Limpopo. It covers all 45 wards of Polokwane Municipality so far; other Limpopo municipalities come next. For each project it shows status, budget per year, budget changes and contractor. All data is collected by hand from public documents. **Nothing updates automatically.**

| Measure | Value (20 October 2026) |
| --- | --- |
| Projects on the map | 472 (363 municipal, 100 provincial, 8 national, 1 district) |
| Status | 181 funded, 148 planned, 58 in progress, 54 complete, 31 deferred |
| Budget lines (one per project, year and funding source) | 870 |
| Budget history entries (what each document said, over time) | 3 396 |
| Clusters | 7: Sebayeng/Dikgale, Mankweng, Moletjie, Molepo/Chuene/Maja, Aganang, City, Seshego |
| Newest document in the data | Q4 performance report 2025/26 (July 2026) |

The Sebayeng/Dikgale cluster (wards 24 and 29 to 33) has the most detail. Every project there was traced through budgets, IDPs, performance reports and annual reports.

## How it works

The map is a static website: HTML, CSS and JavaScript, with no server, database or login. The data lives in CSV files that anyone can open in a spreadsheet. A Python script checks the CSVs and writes the files that the page reads.

```
publisher websites (PDF, DOCX, XLSX)
        |  download + pdftotext / OCR
        v
sources/  (local copies + extracted text, not in git)
        |  read by hand, record figures with page references
        v
data/*.csv  ------------------->  tools/build_data.py  ---> data/munis.js, data/m/<code>.js (+ .wards.js, .details.js), data/projects.json
(projects, budget_lines,          (checks every row,
 history, routes, wards)           pins vs ward boundaries)
        |
        v
git push  --->  GitHub Pages  --->  live site
```

| Part | What it is |
| --- | --- |
| `data/projects.csv` | One row per project: name, sector, status, ward, village, location, implementer, contractor, notes, source links |
| `data/budget_lines.csv` | One row per project, financial year and funding source: original and adjusted budget, rands excluding VAT |
| `data/history.csv` | What each document said about each project over time: amount, VAT basis, progress, page reference |
| `data/routes.geojson` | Road lines for road projects, from OpenStreetMap |
| `data/municipalities.csv` | Limpopo's 22 local municipalities, which are live, and their budget years |
| `data/wards/<code>.geojson` | Ward boundaries per municipality, Municipal Demarcation Board |
| `data/clusters.csv` | Each municipality's clusters and their wards (Polokwane: Final IDP 2026/31 p.101) |
| `data/excluded.csv` | Projects that were checked and left out, with the reason |
| `data/staging/` | Large imports waiting for review. Not in git, not published |
| `tools/build_data.py` | Checks the CSVs and builds the data files; stops on bad rows; warns when a pin falls outside its ward |
| `index.html`, `app.js`, `style.css` | The page: map, filters, list, detail panel, cluster budget table |

Hosting is GitHub Pages from the `main` branch: a push publishes the change. `config.js` (the Google Maps key) is not in git, so the live site shows the free map (OpenStreetMap streets and Esri satellite images).

## Data sources

All data comes from public documents. Polokwane Municipality's budget and IDP documents give most of the numbers. Provincial and agency documents add the projects that the municipality does not build. The file name and URL of every downloaded document are in `sources/urls*.txt` (about 90 documents). `sources/` is the folder next to this repository, not inside it.

| Publisher | Documents | What we take from them |
| --- | --- | --- |
| [Polokwane Municipality](https://www.polokwane.gov.za/budget/) | Draft and final budget (Annexure A, A-schedule SA36), adjustments budget, draft and final IDP | Projects, wards, original and adjusted budget per year, funding source |
| Polokwane Municipality | SDBIP, Q1 to Q4 performance reports, mid-year report, annual report, MPAC oversight report | Status, % progress, targets, contractor and consultant |
| Polokwane Municipality | Bids awarded lists, tender adverts | Contractor, contract value, dates |
| [Capricorn District Municipality](https://www.cdm.org.za/) | IDP, SDBIP, mid-year report, annual report | District projects: water, Eskom electrification |
| [Limpopo Treasury](https://www.limtreasury.gov.za/), [National Treasury](https://www.treasury.gov.za/) | Estimates of Provincial Revenue and Expenditure (EPRE) per vote, adjusted estimates (AEPRE) | Provincial projects: schools, clinics, roads, housing, agriculture |
| [Roads Agency Limpopo](https://www.ral.co.za/) | Annual performance plan, projects under construction, tender bulletins | Provincial road projects and contractors |
| [Limpopo DPWRI](https://www.dpw.limpopo.gov.za/) | Annual performance plan, annual report, budget speech, awarded bids | Public works and road projects |
| Limpopo CoGHSTA, Lepelle Northern Water, PMG | Budget speeches, quarterly reports, committee replies | Housing, bulk water |
| [Municipal Money](https://municipalmoney.gov.za/) | Infrastructure projects API | Cross-check of municipal projects |
| Department of Basic Education | EMIS school master list | School locations |
| OpenStreetMap, Municipal Demarcation Board | Map data | Road lines, ward boundaries |

## Update calendar

The documents follow the municipal financial year (1 July to 30 June) and the deadlines in the Municipal Finance Management Act. The "last seen" column is when Polokwane actually published the document in the last cycle; use it as the guide, not the legal deadline.

| Month | Documents that come out | Last seen |
| --- | --- | --- |
| October | Q1 performance report (July to September) | Oct 2025 |
| November | Limpopo adjusted estimates (AEPRE); RAL project lists | Nov 2025 |
| Late January | Mid-year budget and performance report, Q2 performance report | 29 Jan 2026 |
| January to March | Annual report for the previous year, MPAC oversight report | Mar 2025 |
| February | Adjustments budget (original vs adjusted for the current year) | Feb 2026 |
| March | Draft budget, draft IDP; provincial EPRE per vote | 26 Mar 2026 |
| April to May | Q3 performance report | May 2025 |
| Late May | Final budget, final IDP | 28 May 2026 |
| June | SDBIP for the new year | 25 Jun 2026 |
| Late July | Q4 performance report | 30 Jul 2026 |
| Every quarter | Bids awarded lists (municipality, DPWRI) | irregular |

### Update runs

We do five update runs a year, each after a group of documents comes out:

| Run | When | Documents | Extra step |
| --- | --- | --- | --- |
| 1 | Early March | Mid-year report, Q2 report, adjustments budget, annual report | Move `CHANGE_FY` in `app.js` to the new adjustments year |
| 2 | Mid-April | Draft budget, draft IDP, provincial EPRE | Add the new outer year to budget lines |
| 3 | Early July | Final budget, final IDP, SDBIP, Q3 report | Move `FY` in `app.js` to the new financial year |
| 4 | Mid-August | Q4 report | Mark completed projects |
| 5 | Late November | Q1 report, AEPRE, bids awarded, RAL lists | |

Between runs, check the bids awarded pages once a month for new contractors.

### Backlog (as of 28 November 2026)

These documents have probably come out since the last update on 20 October 2026 and are not in the data. Check whether each is published.

- [ ] Polokwane Q1 performance report 2026/27 (expected October 2026)
- [ ] Limpopo adjusted estimates 2026/27 (expected November 2026)
- [ ] Polokwane bids awarded, Q4 2025/26 and Q1 2026/27
- [ ] RAL and DPWRI project and awarded-bid lists since September 2026
- [ ] Polokwane annual report 2025/26 (draft goes to the Auditor-General in August; published by early 2027)
- [ ] Q3 performance report 2025/26 and signed SDBIP 2025/26: scanned PDFs, text not yet extracted
- [ ] Confirm that everything in `data/staging/` has been merged or rejected

Next due: mid-year report 2026/27 and Q2 report (late January 2027), adjustments budget 2026/27 (February 2027).

## How to add new data

1. Find the new document on the publisher's site. Add its file name and URL to a `sources/urls*.txt` file.
2. Download it and extract the text. `sources/dl.sh` downloads each URL and runs `pdftotext -layout`. Scanned PDFs need OCR (the Q4 2025/26 report was read with rapidocr).
3. Find each project in the text by name, ward and village. `sources/pg.sh <file> <line>` gives the PDF page number of a line, so each figure can carry a page reference.
4. Record what the document says in `history.csv`: amount, VAT basis, progress, page. When the new document replaces older figures, also update `budget_lines.csv` and the status, progress and contractor in `projects.csv`.
5. Put large imports (a whole cluster or a provincial vote) in `data/staging/` first, and merge them after review.
6. Run `python3 tools/build_data.py`. Fix any row it stops on and any pin it warns about.
7. Check the page locally (`python3 -m http.server 9090`), then commit and push. GitHub Pages publishes within a few minutes.

Rules for the data:

- Amounts are rands excluding VAT. If a document gives VAT-inclusive figures or does not say, record that in the `vat` column of `history.csv`.
- Every figure keeps its source document and page number.
- When two documents disagree, record both in `history.csv` and add a `data_issue` note. Do not pick one silently.
- A pin is only as exact as the source: use `village` or leave the location empty when the site is not published.

## Known gaps and risks

- **One person, manual process.** All updates depend on one person reading PDFs. There is no alert when a new document is published.
- **Source files are not backed up.** `sources/` (about 750 MB of PDFs and text) is on one machine and not in git. Publisher URLs change and files are removed, so keep a copy elsewhere.
- **Scanned PDFs.** Some reports are images only and need OCR or manual reading.
- **Approximate locations.** Many budgets give a ward but no site. These pins show the ward (dashed ring) or the village centre (halo).
- **Disputed figures.** Some documents contradict each other or print wrong totals. These projects show a "Figures disputed" badge.
- **Ward boundaries** are the 2020/21 demarcation. Check them again after the next demarcation.

## How you can help

- **Report an error:** open an issue on [GitHub](https://github.com/DougMerciless/rands-on-the-ground/issues) with the project name, what is wrong, and a source (document and page, or a photo of the site).
- **Send a document:** if you find a newer budget, report or bid list, send the link.
- **Locate a project:** a GPS point or a photo of a project site moves a ward or village pin to the real site.
- **Do an update run:** follow the steps above and open a pull request.
