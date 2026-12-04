# Rota Clara

[![CI](https://github.com/Zelezim/field-promoter-app/actions/workflows/ci.yml/badge.svg)](https://github.com/Zelezim/field-promoter-app/actions/workflows/ci.yml)
![PWA](https://img.shields.io/badge/PWA-offline--first-1F6B4A)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-RLS-4169E1?logo=postgresql&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Auth%20%2B%20Postgres-3FCF8E?logo=supabase&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-vision%20audit-412991?logo=openai&logoColor=white)
![Netlify](https://img.shields.io/badge/Netlify-static%20%2B%20function-00C7B7?logo=netlify&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-nightly%20ETL-2496ED?logo=docker&logoColor=white)

**All data in this repository is fictional.** Rota Clara is a sanitized public showcase of a real field-execution system used by promoters at a Brazilian dairy company. It does not name that company, its stores, its people, its network, or its ERP. Vale Verde Dairy, the promoters, the stores, and the SKUs were invented for this portfolio.

Rota Clara turns last night's shipments into this morning's visit agenda. A promoter already walks a fixed weekly route; the job does not redraw the route. It scores every stop so the promoter knows where the shelf needs attention: what shipped, who is a key account, who has not been seen, where product was missing, and which lot — estimated from the invoice date plus shelf life — is about to expire. At the store they check in, count the shelf, log a stock-out with a standard reason, photograph the gondola, and get a structured audit back. The route manager sees coverage, stock-outs, and those audits on one desk.

The static demo runs with zero setup. The SQL, the audit function, and the Python ETL are the real shape of the system, with the model key kept on the server and a mock standing in until a key is configured.

## Screenshots

The interface is Portuguese by default, with an English toggle. These frames are from the English demo clock (Thursday, 19 November 2026).

![Thursday agenda for Camila Duarte, with priority scores](docs/screenshots/agenda.png)

![Why Mercado Serra Clara scores 79.1](docs/screenshots/score.png)

![Shelf audit returned for Mercado Serra Clara](docs/screenshots/audit.png)

![Route manager desk: summary tab with compliance, coverage, billing](docs/screenshots/dashboard.png)

![Day coverage with the check-in map: arrival, departure and the 150 m ring around the registered store](docs/screenshots/checkin-map.png)

![Divergent shelf prices tab](docs/screenshots/prices.png)

![Visit: kg stock typed in pieces, divergent price, stock-out picker with voice note](docs/screenshots/visit-fields.png)

![Delivery planner: two trucks side by side, comparison table and period filter](docs/screenshots/delivery.png)

![Read-only route link for the driver, with Google Maps and print to PDF](docs/screenshots/delivery-route.png)

Also in `docs/screenshots/`: the login (`login.png`), the Portuguese agenda (`agenda-pt.png`), the visit with the audit (`visit.png`), the ad-hoc "Add client" sheet (`adhoc.png`), the dark theme (`dashboard-dark.png`), and a phone-width agenda (`agenda-mobile.png`). Every frame comes from the built demo with the fictional fixture.

## Features

- Fixed weekly route (weekday, morning/afternoon, stop order, weekly or biweekly) with a priority score on every stop.
- Nightly ETL: invoice header → items → product catalog → customer and seller, then the agenda. Every run is logged, and the manager desk shows how fresh the data is (ok, stale after 26 h, failed).
- Check-in **and check-out** with time and GPS. One open visit per promoter. Saving stock, a stock-out or a photo before tapping "I'm at the store" records the arrival automatically (flagged as automatic). Times and averages are management data: promoters never see them.
- **Check-in map** for the manager (`#/dashboard` → Day coverage → pin): arrival, departure and the registered store, drawn to scale with a 150 m ring. A point is "far" only beyond 150 m plus the accuracy the phone reported (that slack is capped at 100 m). The map is a schematic SVG, so it works offline; swap it for a tile map in production.
- **Ad-hoc visits**: "Add client" lets a promoter add a store from their own portfolio to today's agenda (first, after another store, or last). The nightly job never cancels it.
- Shelf count per SKU. By-weight products are typed in pieces and stored in **kg** (factor = catalog net weight per piece; with no factor the promoter types kg).
- **Stock-outs** registered in a batch, each with its reason and an optional voice note. The picker offers only the SKUs invoiced to that store in the last 90 days, with "Show all products" for the rest. Voice notes play back for managers, and a function can transcribe them (see [Voice notes](#voice-notes)).
- **Divergent shelf price**: optional, per SKU, with a manual "too high / too low" tag, collected in the *Divergent prices* tab.
- Before/after photos, and an AI shelf audit as JSON: execution score, defects, opportunities, SWOT, planogram, price visibility, FEFO. A preview of the email to the route manager and the seller. The demo does not send mail.
- Roles and job titles: access depends only on the role (promoter, manager, seller); the header shows a job title when the profile has one ("Route analyst"). **Forgot my password** and **Set your password** (invite or recovery link) screens, with expired and invalid link handling.
- Light and dark theme, and the Rota Clara logo.
- Offline-first installable PWA. The agenda, the counts, and the mock audit live in IndexedDB. After the first load the demo works offline.
- Manager desk in eight tabs: Summary, Promoters, Stores & frequency, Stock-outs, Divergent prices, Day coverage, Voice notes, Audit reports. Period filter (week, month, custom), team filter, compliance against the previous period, billing by store.
- Delivery planner (manager, desktop): open orders grouped by sector, two or more truck routes side by side, load bar per truck, suggested stop order, drag-to-reorder, **re-deliveries**, customers without coordinates, and a read-only route link or PDF for the driver. See [Delivery planner](#delivery-planner).
- Same audit module in the browser and in the server function. The server checks a Supabase JWT and a per-user quota before any model call.

## Architecture

```mermaid
flowchart LR
  subgraph night [Nightly job]
    ERP["Fictional ERP<br/>SQLite stand-in for SQL Server"]
    ETL["Python ETL"]
    ERP --> ETL
  end
  subgraph data [Supabase Postgres]
    WH[("Shipments, routes,<br/>agenda, visits")]
    RLS["Row Level Security"]
    WH --- RLS
  end
  ETL --> WH
  subgraph field [PWA]
    APP["Rota Clara"]
    IDB[("IndexedDB")]
    APP --- IDB
  end
  WH -->|agenda sync| APP
  APP -->|"Authorization: Bearer JWT"| FN["Audit function"]
  FN -->|quota| WH
  FN -->|mock, or OpenAI when configured| AI["Vision model"]
  FN -->|JSON audit| APP
  APP -->|preview| MAIL["Manager and seller"]
```

```mermaid
sequenceDiagram
  participant P as PWA
  participant S as Supabase Auth
  participant F as Audit function
  participant A as OpenAI
  P->>S: Sign in
  S-->>P: JWT access token
  P->>F: POST /api/ai-audit
  F->>F: Verify JWT, consume quota
  F->>A: Counts, reasons, photo. Key stays on the server.
  A-->>F: JSON
  F-->>P: Audit JSON
```

In the static demo there is no Supabase project. The client sends `Authorization: Bearer demo.<userId>`. On Netlify the function accepts that token only while `AI_PROVIDER` is not `openai` and `ALLOW_DEMO_TOKENS` is not `false`. On GitHub Pages the function is absent, the request fails, and the PWA runs the same mock locally.

## Stack

| In this repo | Role |
| --- | --- |
| Vite PWA | Installable offline demo, static build |
| IndexedDB | Agenda, counts, photos, audits on the device |
| Netlify Function | `POST /api/ai-audit` |
| Supabase Auth + Postgres | JWT, RLS, quota table |
| Python 3.12 | Nightly ETL and the priority score |
| SQLite | Offline stand-in for the ERP and the warehouse |
| Docker | Image that runs the nightly job against the fixture |
| GitHub Actions | Lint, test, build |

Day to day the author also works with FastAPI, SQL Server, Power BI, Qlik, and Go/HTMX. The audit contract here is the same one a FastAPI route would serve. The ETL comments assume SQL Server as the source and Postgres as the target; tests never open either.

## Data model

| Table | What it holds |
| --- | --- |
| `promoters`, `sellers`, `profiles` | Field user, seller, and the Supabase Auth link. New accounts start as promoters. |
| `stores`, `products` | Customer master (ABC curve, key account) and the SKU catalog (shelf life, planogram facings). |
| `routes` | Fixed route: weekday, shift, order, weekly or biweekly, week parity. |
| `shipments`, `shipment_lines` | Invoices loaded by the nightly job. `estimated_expiry` is invoice date + shelf life. |
| `agenda_stops` | One row per planned visit, with the score and the six components. |
| `visits`, `stock_counts`, `stockouts`, `visit_photos` | What the promoter did in the store. |
| `ai_audits` | The JSON audit. Inserts are service-role only. |
| `ai_usage` | Per-user, per-day call count. |
| `visits` (times, GPS) | Arrival and departure with accuracy, `checkin_auto`, and a unique index that allows one open visit per promoter. `agenda_stops.adhoc` marks stops a promoter added. |
| `stockout_notes` | Voice notes on stock-outs: private bucket path, seconds, transcript. |
| `store_invoiced_skus` (view) | SKUs invoiced to each store in the last 90 days. |
| `stock_counts` (kg, price), `divergent_prices` (view) | By-weight stock in kg, and the optional shelf price with its manual tag. |
| `delivery_redeliveries` | Order numbers a manager typed to go out again, with their end rule. |
| `etl_runs` | One row per nightly run, for the freshness banner. |
| `delivery_trucks`, `delivery_orders`, `delivery_order_items` | Trucks with capacity and open orders for the delivery planner. Manager read only. |
| `delivery_shared_routes` | Driver links: token, truck, stops without prices, 7-day expiry. Read by token through `get_shared_route`. |

`supabase/migrations/20261119000000_init.sql` is the full DDL, the helper functions, and the policies. The files after it add, in order: the delivery planner, job titles, re-deliveries, visit times and ad-hoc stops, stock-out voice notes, the invoiced-SKU view, kg stock with the shelf price, and the ETL run log.

## Delivery planner

`#/delivery`, manager only, built for a desktop screen. The two delivery frames above use the Portuguese UI.

- **Open orders.** Same rule as the nightly job: no authorized invoice, not deleted, not on a load that already left, placed in the last 60 days (`etl/vale_verde_etl/delivery.py`). The demo has 16 fictional orders in `shared/delivery-demo.js`.
- **Period.** One "from / to" filter on the order's load departure date, or the order date when there is no departure yet. The default window is 60 days back to 7 days ahead, so nothing pending is hidden. Orders more than 3 days old are tagged *antigo / old*.
- **N routes side by side.** Each route picks a truck (4.5 t, 12 t and 9 t in the demo) and ticks customers by sector. A customer belongs to the first route that took it; the other routes show it greyed with that route's tag, so nothing is delivered twice. A comparison table above the columns shows customers, kg, load %, in-town km and time per route.
- **Load.** Below 85% of capacity is fine, 85–100% is near the limit, above 100% is over. Capacity comes from a manager value or, failing that, the heaviest past load rounded up to 100 kg.
- **Stop order.** "Optimize" runs nearest neighbour from the plant and then 2-opt. The manager can then drag rows or use the arrows; the offline SVG map, arrival times and km follow the manual order. Distance is straight line × 1.3 at 45 km/h with 15 min per stop, starting at 08:00.
- **Driver link and PDF.** "Share route" builds a read-only page with names, addresses, kg, volumes and estimated arrival — no prices. Google Maps links are split every 10 points. "Download PDF" opens the same page in print mode. In the static demo the payload travels inside the URL (`#/r/<code>`); with Supabase it is stored under an unguessable token and read through the `get_shared_route` security-definer function (`supabase/migrations/20261201000000_delivery.sql`).

- **Re-deliveries.** An order that left, was not delivered, came back and goes out again already has an authorized invoice, so the open-orders rule would not bring it. The manager types the numbers (`PV-48301`, `48302`, …); the job fetches them even with an invoice, never a deleted one. The list keeps an order for 7 days and drops it earlier only when it leaves on a **new** load (different from the one it came back from) that departed on or after the day it was entered and before today. The load it came back from never ends it. A number the ERP does not know is flagged *not found*, not dropped silently (`shared/redelivery.js` and `evaluate_redeliveries` in the Python job, with the same tests on both sides). The demo ERP knows `48301` and `48302`.
- **Customers without coordinates.** A customer whose address was never geocoded (the demo has one) is still delivered: it stays on the list with a *no location* tag, but it has no ETA, adds no km, and stays off the map and the Google Maps links. The next located stop is measured from the last located one, and the driver link keeps the row.

The routing logic lives in `shared/delivery.js` and is covered by `tests/delivery.test.mjs`.

## Manager desk

`#/dashboard`, manager only. The section tabs are navigation; the period filter (week = 7 days, month = 30 days, or a custom range) and the team filter are separate controls.

- **Compliance** is visits expected by the fixed route against visits completed, with no minimum time. A visit outside the route shows in the numbers but not in the percentage. Everything is compared with the previous period of the same length. Nothing before `dataStart` (22 Oct 2026) counts, which cuts test visits out of the history (`shared/bi.js`).
- **Stores & frequency** classifies each routed store as on track, late (a planned day passed with no visit after it) or no visit, and draws the weekly route.
- **Day coverage** lists the planned and unplanned visits of one day per promoter, flags a day done out of the planned order, and opens the check-in map. An arrival or departure far from the registered store raises a red alert on the row and on the map.
- **Divergent prices** and **Stock-outs** answer "where" and "why", from the same data the promoter typed.
- **Audit reports** keeps the AI reports and the score ranking of the day.
- The banner at the top reads the run log: *ERP data refreshed on 19/11 04:42*, or a warning when the last good run is older than 26 hours or the last run failed.

## Voice notes

The promoter can record a short note while registering a stock-out (the demo also has a sample audio, because a headless browser has no microphone). Managers play it from the *Voice notes* tab. `POST /api/ai-transcribe` (`netlify/functions/ai-transcribe.js`) transcribes it: same JWT check as the audit, the speech key stays on the server, and with `AI_PROVIDER=mock` the answer is a clear *not configured* instead of an invented text. Audio travels as a data URL in the JSON body, which is plenty for a few seconds of speech. On a static host the function is absent and the tab says so.

## How the agenda score works

The route order does not change. The score says where to spend the hour if the day runs long. Each signal is scaled from 0 to 1. The weights sum to 1. The headline is the weighted sum times 100, rounded to one decimal, half away from zero (the same rounding in JavaScript and Python).

| Weight | Signal | How it is scaled |
| --- | --- | --- |
| 0.30 | Volume shipped | Invoiced value over the 28 days before the visit, min–max across that promoter's stops that day |
| 0.20 | ABC curve | Customer curve from the commercial master: A = 1, B = 0.6, C = 0.3 |
| 0.15 | Days since last visit | Days / 21, capped at 1. No completed visit in the window = 1 |
| 0.15 | Recent stock-out | Events in the 14 days before the visit / 3, capped at 1 |
| 0.10 | Key account | 1 or 0 |
| 0.10 | Lot near expiry | Latest invoice of each SKU, plus catalog shelf life. The soonest SKU: `(20 - days left) / 20`, capped at 0 and 1 |

The job runs the night before, so invoices, visits, and stock-outs dated on the visit day itself are not in the score. Expiry is an estimate, not a scanned lot.

On Camila Duarte's Thursday route the spread is intentional: Mercado Serra Clara is a key account with a recent stock-out and a frescal lot about six days out (about 79). Padaria Aurora was visited yesterday and ships very little (about 7). Mercado Vila Aurora has not been seen in the window.

A biweekly stop runs when `ISO week % 2` equals the route's `weekParity`. Empório das Flores is on the demo Thursday because 19 Nov 2026 is ISO week 47.

## AI audit JSON

`POST /api/ai-audit` with `Authorization: Bearer <jwt>` and a body of `storeId`, `counts`, `stockouts`, an optional `photoDataUrl`, and the lot estimate. The mock (`shared/audit-core.js`) and the OpenAI path return the same shape. The photo is attached for the vision model; the mock scores the counts and says so.

```json
{
  "source": "mock",
  "model": "mock-rota-clara-v1",
  "storeName": "Mercado Serra Clara",
  "executionScore": 78,
  "planogramCompliance": 0.88,
  "priceVisibility": 0.92,
  "fefo": {
    "compliant": true,
    "notes": "No short-dated unit was flagged. Expiry on the agenda is estimated from the invoice date plus shelf life."
  },
  "defects": [
    {
      "sku": "VV-FRE-500",
      "type": "facing",
      "severity": "medium",
      "detail": "Minas fresh cheese 500g: 2 facings on the shelf, planogram asks for 4."
    },
    {
      "sku": "VV-LEZ-1000",
      "type": "stockout",
      "severity": "high",
      "reason": "supplier",
      "detail": "Lactose-free milk 1L: out of stock because the last order arrived short."
    }
  ],
  "opportunities": [
    {
      "sku": "VV-REQ-220",
      "type": "secondary_display",
      "detail": "Creamy requeijão 220g can sit beside the bakery counter as a second point."
    }
  ],
  "swot": {
    "strengths": ["Key account: the seller can negotiate space this week."],
    "weaknesses": ["Lactose-free milk 1L is out of stock."],
    "opportunities": ["Creamy requeijão 220g can sit beside the bakery counter."],
    "threats": ["A lot estimated from the invoice may expire in 6 days."]
  },
  "expiryRisks": [
    {
      "sku": "VV-FRE-500",
      "daysLeft": 6,
      "action": "Rotate that lot forward and tell the seller."
    }
  ],
  "summary": "Mercado Serra Clara: execution 78/100 from the shelf count.",
  "notify": {
    "to": [
      "renata.pacheco@vale-verde.example",
      "otavio.lima@vale-verde.example"
    ],
    "subject": "Shelf audit · Mercado Serra Clara",
    "preview": true
  }
}
```

Set `AI_PROVIDER=openai` and `OPENAI_API_KEY` and the function sends the counts plus the photo to the Chat Completions API (`gpt-4o-mini` by default) with `response_format: json_object`. No key, no call: the function returns 503 rather than silently pretending.

## Security

- The browser never holds the model key. It holds a Supabase access token.
- The function verifies an HS256 JWT with `SUPABASE_JWT_SECRET`. Demo tokens are rejected as soon as the real provider is on, or when `ALLOW_DEMO_TOKENS=false`.
- Quota is `public.consume_ai_quota`, executed with the service role. If that database is not configured, the function uses a process-local counter and does not fall open when the database is configured and errors.
- Row Level Security: a promoter reads and writes their own route and visits; a seller reads their stores, shipments, and audits; a manager reads the team. `ai_audits` has no insert policy for `authenticated` — the function writes it. A new user trigger inserts `role = 'promoter'`; a manager is granted with the service role, not via signup metadata.
- `.env.example` lists every variable. Nothing secret is committed. `.netlify` is gitignored.

## Run it

Demo, no environment variables:

```bash
npm install
npm run dev
```

Open the app and pick Camila Duarte, Henrique Lopes, Beatriz Nunes, Renata Pacheco (the route manager, who also sees **Delivery**) or Lucas Moreira (a manager with the job title "Route analyst"). The demo has no passwords: the sign-in screens for setting and recovering one only validate and explain. `npm run build` then `npm run preview` serves the production PWA.

```bash
npm test          # score, agenda, audit, JWT, quota, delivery, re-deliveries, geo, BI, visits, kg/price, transcription
npm run lint
pip install -r etl/requirements.txt
pytest            # score, ERP join, transforms, JS/Python parity, open orders, re-deliveries, geo, ad-hoc, run log
python -m vale_verde_etl --date 2026-11-19 --promoter promo_camila
```

Docker, from the repo root:

```bash
docker build -t rota-clara-etl .
docker run --rm rota-clara-etl
```

Netlify: build command `npm run build`, publish `dist`. The functions are `netlify/functions/ai-audit.js` at `POST /api/ai-audit` and `netlify/functions/ai-transcribe.js` at `POST /api/ai-transcribe`. Add the variables from `.env.example` in the Netlify UI when you leave mock mode.

GitHub Pages (project site): `BASE_PATH=/<repo>/ npm run build` and publish `dist`. The audit then runs on the device, because Pages has no function. That is the same module the function calls.

Apply the database with the Supabase CLI (`supabase db push`) when you have a project. The demo does not need it.

Regenerate the fictional fixture, if you change the generator:

```bash
python scripts/generate_fixture.py
```

CI checks that `shared/fixture.json` still matches the generator.

## Layout

```
src/                     PWA
shared/                  score, agenda, audit, delivery and re-deliveries, geo, BI, visits, weight, price, fixture — imported by the PWA and the functions
netlify/functions/       POST /api/ai-audit, POST /api/ai-transcribe
supabase/migrations/     schema and RLS
etl/vale_verde_etl/      extract, transform, load, score, open orders, re-deliveries, geo, ad-hoc, run log
scripts/                 fixture generator, icons, screenshots
docs/screenshots/        frames from a real run of the built app
```

## Roadmap

- Sync the on-device outbox to Supabase instead of only posting the audit.
- Store photos in Supabase Storage; the table already keeps a `storage_path`.
- Replace the invoice-date expiry estimate with a scanned lot when the ERP has one.
- Ship the same audit contract as a FastAPI service next to the nightly job.
- A Power BI or Qlik model on `agenda_stops`, `stockouts`, and `ai_audits`.

## About the author

Abner Mazur is a Data Analyst and AI Solutions Analyst. He studied Economics and Systems Analysis, and he is AWS and Power BI certified. He works with data and AI in the Brazilian dairy industry — this repository is the public, fictional version of that field-execution work.

[linkedin.com/in/abnermazur](https://www.linkedin.com/in/abnermazur)

## License

[MIT](LICENSE)
