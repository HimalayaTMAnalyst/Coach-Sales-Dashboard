# Himalaya — Sales Activity & Coaching Monitor

Mobile-first PWA implementing the PRD *Sales Activity & Coaching Monitoring App* (v0.1).
Theme matches **Himalaya Sales Intelligence** (`Himalaya-Sales-Dashboard`): same palette
(`#006b54` green, `#bfd637` lime, `#f4f7f1` paper), Georgia display type, Geist UI font, flat
bordered panels, same sidebar/topbar/login layout and stack (Next.js 16, React 19, lucide, recharts).

## Run with Docker (recommended)

```bash
cp .env.example .env        # set SESSION_SECRET (and CRON_SECRET)
docker compose up -d --build
# http://localhost:3000 · health: /api/health
docker compose logs -f app  # logs
docker compose down         # stop (data stays in volume app_data)
docker compose down -v      # stop and wipe data (regenerates demo data)
```

Daily alert job from the host / any scheduler:
`curl -X POST -H "x-cron-secret: $CRON_SECRET" http://localhost:3000/api/jobs/run`

Behind HTTPS (Caddy / reverse proxy), set `INSECURE_COOKIES=false` in `.env`.

### Public link (Cloudflare Quick Tunnel)

```bash
docker compose --profile public up -d                              # app + tunnel
docker compose logs tunnel | grep -o 'https://.*trycloudflare.com' # the public URL
docker compose stop tunnel                                         # close public access
```

The quick-tunnel URL changes every time the tunnel container is recreated. For a permanent
domain, use a named Cloudflare Tunnel on the company account. On a public URL keep
`SHOW_DEMO_ACCOUNTS=false` and a strong `DEMO_PASSWORD`; failed logins are throttled
(8 per IP+username per 15 minutes).

## Deploy to Vercel (production)

Vercel has no persistent disk, so on Vercel the app stores its state in **Upstash Redis**
(`lib/kv.ts`); Docker and `npm run dev` keep using `data/db.json`.

1. **Import** this GitHub repo at vercel.com → *Add New… → Project*. Framework is detected (Next.js); no build settings to change.
2. **Database**: Project → *Storage* → *Create Database* → **Upstash for Redis** (free plan, region **Singapore**, matching `sin1` in `vercel.json`) → connect it to the project. This adds `KV_REST_API_URL` / `KV_REST_API_TOKEN`.
3. **Environment variables** (Project → Settings → Environment Variables, Production + Preview):

   | Name | Value |
   | --- | --- |
   | `SESSION_SECRET` | long random string (signs the login cookie) |
   | `DEMO_PASSWORD` | strong shared password for all accounts |
   | `CRON_SECRET` | random string; Vercel Cron sends it as `Authorization: Bearer …` |
   | `SHOW_DEMO_ACCOUNTS` | `false` |
   | `DEMO_AUTO_RESEED` | `true` while on demo data; **`false` once real data is uploaded** (otherwise it is regenerated every new month) |

   The app refuses to run on Vercel without `SESSION_SECRET`, `DEMO_PASSWORD` and the Redis variables.
4. **Redeploy** (Deployments → ⋯ → Redeploy) so the variables apply. Check `https://<project>.vercel.app/api/health`.

Every push to `main` deploys to production; other branches get preview URLs. The daily alert job runs
via Vercel Cron at 06:00 WIB (`vercel.json`). Preview and production may share one Redis database:
set `KV_PREFIX=preview` on Preview so they don't touch each other's data.

Writes are serialized with a short Redis lock plus a version compare-and-set, so concurrent users on
different serverless instances never overwrite each other. Activity photos are stored as separate
keys and served (login required) from `/api/photos/<id>`.

## Run without Docker (development)

```bash
npm install
npm run dev            # http://localhost:3000
npm test               # KPI formulas, permissions, coaching flow, alerts, CSV import
npm run build && npm start
```

Demo accounts (password = `DEMO_PASSWORD`, `himalaya` in local dev; quick-pick chips when `SHOW_DEMO_ACCOUNTS=true`):
`tm` Trade Marketing (all regions, admin) · BRM per region: `brm.sumatera`, `brm.jkt`, `brm.jateng`, `brm.jatim`, `brm.outer`, `brm.pusat`.
Salesmen are master data (they don't log in): the region's BRM logs activities, check-marks and coaching answers on their behalf.
Data is generated for the current month into `data/db.json` (delete it, or Admin → *Reset data demo*, to regenerate).

## PRD coverage

| Module | Implemented |
| --- | --- |
| 1 Sales tracking | ST-01..07: KPI cards on working days, daily trend vs pro-rata, drill-down Nasional → Region → Area → Tim/Distributor → Salesman → Outlet, channel filter GT/MT, status On track/At risk/Off track, brand/SKU/TOP breakdown, MoM/YoY, CSV(Excel)/PDF export |
| 2 Go-to-Market | GA-01..06, GA-08: monthly action plan, weekly to-do (assign/repeat), 6 activity types, quick log (≤ 4 taps, photo compressed, optional GPS = GA-07), opportunity log, new-outlet pipeline, compliance heatmap |
| 3 Coaching | SC-01..07: session, checklist Coach Y/N × Coached Y/N (aligned / perlu klarifikasi), action plans with PIC & progress (only the coach closes), coached-only feedback, history, "Buat coaching" from at-risk node, rating |
| 4 Alerts | RA-01..07 rule engine (idempotent, daily + `POST /api/jobs/run`), inbox sorted by due date, read/snooze, quiet hours, local PWA notifications |
| 5 Dashboard | MD-01..05: scorecard, activity & coaching effectiveness, achievement × compliance matrix, ranking, PRD success metrics |
| Trade Marketing | 1-tap check-mark on to-dos + per-visit checklist (template in Admin), **Outlet** tab mapping each salesman's outlets, page per outlet (`/activity/outlet/[id]`) with activity history & re-assign, region filter for TM, outlet picker buttons by assigned region |
| DMA | Secondary sales from Microsoft Fabric (`analytics.secondary_dma_sales`, CPD OTC) on Sales tracking; synced daily by the cron job or Admin → *Sync DMA sekarang* |
| Admin | CSV upload (sales/target, id-ID number format), thresholds, checklist template, focus SKU, TOP outlet, working calendar, audit trail |
| NFR | Role/hierarchy scoping on every read & write, audit trail, offline queue with exactly-once replay, service worker, 30-day session, security headers |

KPI formulas (`lib/kpi.ts`): Achievement = A/T · Gap = T−A · Run rate = A/d · Required = (T−A)/(D−d) ·
Projected = A + run rate × (D−d), with d/D = **effective working days** (Sundays & holidays excluded; status hidden before workday 5).

## DMA connection

Preferred: set `SALES_DASHBOARD_USERNAME` / `SALES_DASHBOARD_PASSWORD` (a dedicated Himalaya Sales Dashboard account; optional `SALES_DASHBOARD_URL`). The app logs in, downloads the dashboard's published DMA dataset (`/api/dma-dataset`), logs out and keeps only aggregates, so the numbers match the DMA dashboard. Fallback below: Fabric directly.

Full list of Vercel keys: [docs/VERCEL_ENV.md](docs/VERCEL_ENV.md). Required: `FABRIC_SQL_HOST`, `FABRIC_DATABASE`, `FABRIC_TENANT_ID`
(optional `FABRIC_DMA_TABLE`). Then, as `tm`: Admin → *Hubungkan akun Microsoft* → enter the code at microsoft.com/devicelogin with a
work account that can already read the DMA warehouse (same delegated approach as the Sales Dashboard). The rotating refresh token is
stored AES-256-GCM encrypted (KV key `fabric-auth` / `data/fabric-auth.json`). A service principal (`FABRIC_CLIENT_ID` /
`FABRIC_CLIENT_SECRET`) is used instead when no account is connected. Only aggregates are stored (KV key `dma` / `data/dma.json`);
the last good snapshot is kept if a sync fails.

## Architecture

- `lib/actions.ts` — the single write path: every mutation is a named command checked against the permission matrix and audit-logged. The offline queue replays the same commands (deduped by `clientId`).
- `lib/store.ts` — repository for the whole state as one JSON document: Upstash Redis on Vercel, a JSON file in Docker/dev. To move to Postgres, re-implement `loadDb` / `mutateDb`; collections in `lib/types.ts` map 1:1 to tables.
- `lib/alerts.ts` — RA-01..07 rules. `lib/analytics.ts` — aggregation & drill-down.

## Before production (open items from the PRD)

Phase 0 validation (hierarchy, data source, TOP/focus definitions, thresholds) · SSO (Google/M365) or email OTP instead of the demo password ·
real web push (VAPID) / WhatsApp · Postgres + DMS integration · custom domain per IT standards.
