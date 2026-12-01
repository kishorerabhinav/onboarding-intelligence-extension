# Onboarding intelligence: Tableau dashboard extension

A Tableau dashboard extension for **ABC LLC**, a fictional B2B SaaS company. All data is fake. It shows customer-onboarding health in three views:

- **Overview**: on-time completion gauge and trend, active onboardings by stage (streamgraph), schedule position (beeswarm), NRR / GRR retention, stage flow (Sankey), and a breakdown that switches between Status, Segment, Region, Owner and Owner rank (bump chart).
- **Delayed accounts**: a breakdown table with filters, search, a column picker, sortable headers, stage pills, value bars, and 6-stage progress strips.
- **Account investigation**: profile, planned-vs-actual stage timeline, stage-pace radar, activities, blockers and a rule-based remediation playbook.

Hover any chart to highlight a series. Click stages, segments, owners or dots to drill into the table or into one account. The **i** button shows every metric definition.

## How it gets its data

Inside Tableau, the page reads the workbook's four tables row by row through the Extensions API (`getLogicalTablesAsync` and `getLogicalTableDataReaderAsync`). Any worksheet on the dashboard that uses those data sources is enough. Tables are recognised by their columns, not by their names:

| Table | Recognised by |
|---|---|
| `onboarding_accounts` | `Account Name` |
| `onboarding_stages` | `Planned Start` |
| `onboarding_activities` | `Activity Order` |
| `arr_bridge` | `Starting ARR` |

Opened in a normal browser, the page loads the same CSVs from `data/` as a preview, and the header says **Preview (CSV)**. If a table or field is missing, the page shows which one and which fields it found.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page shell and the minimal theme (Muli, golden-ratio type scale, Fibonacci spacing) |
| `app.js` | Data model, metrics, views and interaction |
| `tableau.extensions.1.latest.min.js` | Tableau Extensions API, vendored |
| `onboarding-intelligence.trex` | Manifest pointing at GitHub Pages (Tableau Desktop, Cloud or Server) |
| `onboarding-intelligence-local.trex` | Manifest pointing at `http://localhost:8765` for local development |
| `data/*.csv` | The fake dataset, used by the browser preview and by the workbook |
| `tableau/` | The workbook that hosts the extension |

## Run it

- **Tableau Desktop:** open `tableau/Onboarding Intelligence.twbx`. When Tableau asks, allow the extension.
- **Tableau Cloud / Server:** a site admin must add `https://kishorerabhinav.github.io` to the extension safe list (Settings → Extensions).
- **Tableau Public:** custom dashboard extensions don't run there.
- **Local development:** run `python -m http.server 8765 --bind 127.0.0.1` in this folder and use the `-local.trex` manifest.

Fake data, as of 30 Nov 2026. It is a concept demo, not a product.
