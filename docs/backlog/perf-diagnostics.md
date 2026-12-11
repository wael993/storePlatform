# PERF-DIAG-1 — Collect request-speed data from production logs (temporary)

**Type:** Investigation · **Priority:** High · **Labels:** api, performance, logging
**Status:** code ready (2026-11-25), checked locally twice → deploy → collect (max 3–4 days) → analyse → fix tickets → **remove**

Run it as: **deploy diagnostics → ship the known fixes in parallel → analyse as soon as patterns repeat →
write fix tickets → remove diagnostics.** Measuring does not block fixes that need no measurement.

## Why

The Render log of 2026-11-23 14:23 → 11-24 09:49 (`renderlogs.md`, 2,000 lines) shows that the
**oneDollar** tenant (~2,500 products) is slow and everyone else is fast:

| Endpoint (oneDollar) | median | p90 | other tenants median |
|---|---|---|---|
| GET selling-invoices | 7.0 s | 10 s | 0.3 s |
| GET customers | 7.2 s | 9.8 s | 0.8 s |
| GET suppliers | 7.8 s | 10 s | – |
| GET products/catalog | 1.9 s | 7.2 s | 0.36 s |

The product count explains the catalog only. Customers, suppliers and selling-invoices grow with
**history** (invoices, daily actions), so record those counts too (see *History counts*).

Today's log line has method, path, status, total ms, tenant. It can **not** tell us:

1. Is the time spent in Postgres, waiting for a pool connection, in Redis, or in Node (JSON, JS filtering)?
2. How big are the responses?
3. Which query-string filters were sent (does selling-invoices load the whole history)?
4. Does the 10-connection pool queue up during page-load bursts (e.g. `currency-settings` took 9 s at 15:28:34)?
5. Which cache lists miss (hit rate ~25 %, deletes stayed at 8 the whole day, so invalidation is not the cause)?
6. Does one heavy tenant block the event loop for all tenants?

## Success criteria (the analysis is done when we can write these down)

For **oneDollar**, per endpoint `selling-invoices`, `customers`, `suppliers`, `products/catalog`:

- [ ] median and p90 total ms, split into **DB ms / Redis ms / Node ms** (Node = total − DB − Redis, roughly)
- [ ] queries per request and response size (kb)
- [ ] which filters are sent (`qs=`), and how many calls load the full history (no date filter)
- [ ] how many calls are duplicates (same user, same path, same second)

Platform-wide:

- [ ] does `poolWaiting` > 0 line up with the slow minutes? (yes/no + how often)
- [ ] worst `loopLagMax` and whether other tenants were slow in the same minute
- [ ] cache hit rate per list, and the TTL in use on Render
- [ ] oneDollar history counts (below)

## What the diagnostics add

All in `services/api-store-platform/src/shared/perfDiagnostics.ts`, **off unless `PERF_DIAGNOSTICS=true`**.
Only shapes are logged (query-string *keys*, SQL with `$n` placeholders, cache key prefixes), never values.

| Where | Output | Answers |
|---|---|---|
| Every request line | `db=12q/840ms poolWaiting=4 cache=35ms kb=1450 qs=issuedDateFrom,issuedDateTo req=ab12cd34` | 1, 2, 3, 4 |
| Query ≥ 500 ms | `WARN [PERF] slow query 1234ms poolWaiting=3 req=… GET /api/data/customers sql="select …"` | which SQL is slow |
| Once a minute | `INFO [PERF] minute requests=… maxInFlight=… loopLagP99=…ms loopLagMax=…ms heapMb=… rssMb=… pool=10total/2idle maxPoolWaiting=… slowQueries=… cache: products:list=3h/10m …` | 4, 5, 6, memory |

`db=` counts queries on the main pool only (reads). Queries inside `inTransaction()` use the second
pool and are not counted; writes were not slow in the log. `cache=` times the Redis generation read,
get and set; the invalidate after writes is not timed.

**Cost:** one timer per query / Redis call and a slightly longer log line; no extra queries. If
`loopLag` or request times jump compared with the Render log above, shorten the window.

How to read one request line:

- `db=…ms` is the **sum** of all query times (pool wait included). Parallel queries overlap, so it can be
  larger than the request's total ms. Read it as "DB work", not "share of the request".
- `cache=…ms` is the sum of Redis calls, also overlapping. Missing = no Redis call.
- `total ms ≫ db ms + cache ms` → time is in Node (JS filtering, JSON) → fix the code path, not the DB.
- `cache ms` high → Redis round trips are slow (network to Redis), not the DB.
- `db ms` high, `poolWaiting > 0` → pool queue → fewer parallel requests per page / bigger pool.
- `db ms` high, `poolWaiting = 0` → slow SQL → look at the matching `[PERF] slow query` line (same `req=`).
- `db=300q` → N+1 query loop.
- `kb` in the thousands → response too large → paging / delta sync.
- `OPTIONS … db=0q/0ms` lines appear only locally (CORS preflight, web and API on different ports).

## Local findings (2026-11-25, two local runs, local Postgres + Redis Cloud)

Absolute times are not production times (local DB, remote Redis). Shapes and counts are.

1. **Redis is slower than Postgres for small lists.** ~180 ms per Redis call; a cache hit = 2 calls ≈ 360 ms.
   `GET /units` HIT: total 380 ms, db 21 ms, cache 352 ms. The same list from Postgres: 6–60 ms.
   `GET /products`: `cache=3027ms` (5 lists in parallel). Cause: distance to Redis Cloud.
2. **Cache TTL is 60 s** in the local `.env` (`REDIS_CACHE_TTL_SECONDS='60'`, every `Cache SET … ttl=60`).
   The catalog is polled every 5 min, so it always misses. If Render uses 60 s too, this explains most
   of the ~25 % hit rate. **Do not just raise it:** the Redis plan is **30 MB**. Every write starts a new
   cache generation (`:g11` → `:g12`) and old copies stay until their TTL ends; oneDollar's product list
   is ~1 MB (estimate: 4 kb for 11 products), so a long TTL can fill 30 MB → evictions or write errors.

   **Update 2026-11-26 — new Redis Cloud database in Frankfurt** (connected locally; goes to Render with the deploy):

   | | old Redis | new Redis (Frankfurt) |
   |---|---|---|
   | round trip from the developer laptop | ~180 ms per call | ~83 ms median (79–92, 20 PINGs) |
   | plan | 30 MB | 30 MB (`maxmemory` is hidden by Redis Cloud) |
   | used memory | ? | 2.1 MB (empty, 1 key) |
   | eviction policy | ? | `volatile-lru` |
   | evicted keys | ? | 0 |

   - The laptop number includes the home connection; from Render (Frankfurt) expect a few ms. `cache=` in
     the production log gives the real value.
   - `volatile-lru` evicts the least-used keys **that have a TTL** (all cache lists do) instead of refusing
     writes. A full cache therefore means extra misses, not errors, so a longer TTL is safe to try.
     Generation keys (`incr`, no TTL) are never evicted; they are a few bytes per tenant.
   - **TTL plan:** deploy with `REDIS_CACHE_TTL_SECONDS=60` (only the region changes), then after ~1 day
     raise it to `600` (10 min, longer than the 5-min catalog sync) as its own Deploy-log row. Compare the
     per-list hits/misses in `[PERF] minute` before and after, and watch evicted keys in the Redis Cloud console.
3. **Duplicate requests, seen in both runs:**
   - invoices page: `selling-invoices` with `issuedDateFrom,issuedDateTo` (4 kb) **and without any filter**
     (65 kb = whole history); `buying-invoices` the same (2 kb + 5 kb).
   - dashboard: `selling-invoices?dateFrom,dateTo,includeCharts,summaryOnly` twice.
   - `products/catalog` and `products/catalog?all` at the same moment.
4. **Many queries per request:** `GET /products` 33–39, `filter-values` 23, `customers` / `suppliers` 21,
   `currency-settings` 15. Each holds 3–4 connections at once (`poolWaiting=3–4` even locally).
5. **Backup worker queries are slow even locally:** 660 ms (claim `… for update skip locked`) and 1,344 ms
   (stale-backup update) on `platform.tenant_backups`. Background only; check for an index on
   `(status, created_at)` / `(status, updated_at)`.
6. `heapMb` > `rssMb` locally is a macOS measuring quirk; trust the Render numbers.

## Ship now (needs no PERF data) — in parallel with the collection

Log each deploy in *Deploy log* so the analysis can compare before / after.

- [x] **Refresh race logs users out** (highest). _Fixed in code 2026-11-26 (`web/…/src/api/refreshSession.ts`,
      one shared call + Web Lock across tabs) — add the deploy to the Deploy log; expect `Refresh token not found` (old: `reuse detected`) bursts to stop._ `web/store-platform-frontend/src/api/storePlatformApi.ts`
      (`baseQueryWithReauth`), `shared/hooks/useSilentRefresh.ts`, `offline/syncService.ts` each call
      `/refresh` on their own; parallel 401s → one wins, the rest get 401 → `logout()`.
      Fix: one shared in-flight refresh promise.
- [x] **Duplicate fetches** (finding 3). _Fixed in code 2026-11-26: the unfiltered selling/buying-invoices
      calls only read `nextInvoiceNumber` (tenant-wide); they now send the table's default "today" filter
      (`todayInvoiceListParams` in `SellingInvoice/utils.ts`), so they share the table's request
      (`SellingInvoicesPage`, `PartyActivityTable`). Not duplicates, left as is: dashboard KPI card vs
      sales/profit chart (different date ranges); `products/catalog` vs `?all` (scoped vs all products —
      see fix ticket 4). Expect: no `GET /selling-invoices` / `/buying-invoices` line without `qs=`._
- [x] **`/projects` called when the page is off** — 403 on ~95 % of calls in the Render log. _Fixed in code
      2026-11-26: `NewSellingInvoicePanel` and `QuickEntryModal` skip the query unless the tenant has the
      `PROJECTS` page (`getTenantActions(…).isTenantProjectsEnabled`, the middleware's check, kept fresh on every
      token refresh) **and** the role has `SEE.projects` (the controller's check). Expect: `GET /projects 403` lines to stop._
- [x] **Log message lies:** "Refresh token reuse detected — revoking all sessions" (`apis/api.controller.ts`) revoked
      nothing. _Fixed 2026-11-26: now "Refresh token not found (already used or revoked) — refresh refused"._
- [x] **Logger drops metadata:** `shared/logger/logger.ts` printed only `message`. _Fixed 2026-11-26: an allowlist
      of metadata is appended as `key=value` — ids (`…Id`), ips (`ip`, `…Ip`), `quantity`, `sessionsRevoked`,
      `status`. Names, emails, user agents, objects and error details (stack, pg `detail`) stay out (personal data)._
- [x] Stale label `[MONGO_DB]` in an error log line. _Already gone in code (commit `aa1f0008`); the Render log predates that deploy._
- [x] Every route error → 409 in `selling-invoice/api.routes.ts` (`handleRouteError(error, 409, …)`), validation included.
      _Fixed 2026-11-26 at the root: `ValidationError` (`db/modelSchema.ts`) carries `httpStatus 400` +
      `FIELD_IN_NOT_VALID_FORMAT`, so every route answers 400 for a refused write. Bugs (`TypeError`…) and DB failures now answer 500
      `INTERNAL_SERVER_ERROR`, integrity violations (SQLSTATE 23) 409 `DATA_CONFLICT`, both without SQL/params
      (`middleware/errorHandler.ts`, 2026-11-26). Still open: ~80 plain `Error`s carrying input rules
      (cash, employee, label template, opening balance) keep the route default; converting them to
      `InvalidParameterError` + codes is a separate change. The selling and buying invoice forms now show
      the `apiErrors.<errorCode>` translation (en/ar/de) via `getTranslatedApiErrorMessage` (2026-11-26)._
- [ ] Check on Render (no code): `REDIS_CACHE_TTL_SECONDS`; Redis Cloud region (should be Frankfurt /
      `eu-central-1` like Render), used memory vs 30 MB, evicted keys, eviction policy.
      _2026-11-26: new Redis in Frankfurt created (30 MB, `volatile-lru`, see finding 2). Still to do at deploy:
      set `REDIS_HOST` / `REDIS_PORT` / `REDIS_USERNAME` / `REDIS_PASSWORD` / `REDIS_ENABLED=true` /
      `REDIS_CACHE_TTL_SECONDS=60` on Render, and note the TTL Render had before in the Deploy log._

## Steps

1. **Deploy (2026-11-26).** Render → API service → Environment → add `PERF_DIAGNOSTICS=true` → deploy.
   Check the first minute: one `[PERF] minute` line appears, request lines end with `db=… req=…`.
   Run the *History counts* query once on prod.
2. **Collect — max 3–4 days** (until ~2026-11-30). Export the Render log once a day (retention may be short)
   into `perf-logs/YYYY-MM-DD.log` in the repo root (not committed). **Stop early** once the success
   criteria can be filled and day 2 shows the same shapes as day 1.
3. **Analyse** with the recipes below. Fill in *Results*.
4. **Open fix tickets** in this order unless the data says otherwise; link them from *Results*
   (and `INV-PAGE-1` in `later-tickets.md` where it fits) so this ticket does not become the home for all perf work:
   1. bound / slim selling-invoices **and buying-invoices** (date range or paging in SQL). Buying is worse today:
      `buying-invoice/api.controller.ts` `getBuyingInvoices` loads every row (`pgFind` with the warehouse filter
      only) and filters dates / search in Node, so the duplicate-fetch fix shrank its response, not its DB time.
   2. customers / suppliers balances (one SQL aggregate or a party picker instead of the full ledger)
   3. Redis: region done (Frankfurt, 2026-11-26); TTL 60 → 600 and whether 30 MB is enough — decided by the
      hit rate and evicted keys after the TTL change (finding 2)
   4. catalog: smaller payload, "changed since" sync, less polling
   5. pool size / page fan-out — only if `poolWaiting` is really high
5. **Remove the diagnostics** (checklist at the end), delete `PERF_DIAGNOSTICS` on Render. Lasting numbers
   go into the fix tickets or `docs/reference/*`.

Out of scope for this track: PERM-1 and the optimistic-UI work.

## Deploy log

| Date / time (UTC) | What was deployed | Expected effect on the numbers |
|---|---|---|
| 2026-11-26 | `PERF_DIAGNOSTICS=true` | baseline starts |
| _(deploy day)_ | Redis moved to the new Frankfurt database, TTL still 60 s (previous Render TTL: ___) | `cache=` per request drops; hit rate unchanged |
| _(deploy + ~1 day)_ | `REDIS_CACHE_TTL_SECONDS` 60 → 600 | catalog / list hit rate up; watch evicted keys |
| _(before 12-05, seen in log)_ | PERF-BOOT-1 (web + `sync/changes`) + PERF-BAL-1 steps 1–3 (API) | no 14-min `sync/bootstrap` rhythm; no `invoice_items` slow queries under customers / suppliers / party-balances — **both confirmed** in the 12-05 → 12-07 log |
| | | |

## History counts (run once on prod, read-only)

```sql
select t.name,
  (select count(*) from store.invoices i where i.tenant_id = t.tenant_id)          as selling_invoices,
  (select count(*) from store.buying_invoices b where b.tenant_id = t.tenant_id)   as buying_invoices,
  (select count(*) from store.daily_actions d where d.tenant_id = t.tenant_id)     as daily_actions,
  (select count(*) from store.customers c where c.tenant_id = t.tenant_id)         as customers,
  (select count(*) from store.suppliers s where s.tenant_id = t.tenant_id)         as suppliers,
  (select count(*) from store.products p where p.tenant_id = t.tenant_id)          as products
from platform.tenants t
order by selling_invoices desc;
```

## Analysis recipes

```bash
L=(perf-logs/*.log)   # array: works in zsh and bash

# per endpoint: count, avg total / db / cache ms, queries, kb (oneDollar only; drop the first grep for all)
grep -h 'tenant="oneDollar"' "${L[@]}" | grep ' db=' | awk '{
  p=$6; gsub(/\/[0-9a-f-]{20,}/,"/:id",p); k=$5" "p; t=0; dm=0; q=0; cm=0; kb=0
  for(i=1;i<=NF;i++){
    if($i~/^[0-9]+ms$/&&!t){t=$i+0}
    if($i~/^db=/){split(substr($i,4),d,"q/"); q=d[1]; dm=d[2]+0}
    if($i~/^cache=/){cm=substr($i,7)+0}
    if($i~/^kb=/){kb=substr($i,4)}
  }
  n[k]++; T[k]+=t; D[k]+=dm; C[k]+=cm; Q[k]+=q; K[k]+=kb
} END{for(k in n) printf "%5d tot=%6d db=%6d cache=%5d q=%4d kb=%6d %s\n",n[k],T[k]/n[k],D[k]/n[k],C[k]/n[k],Q[k]/n[k],K[k]/n[k],k}' | sort -t= -k2 -rn | head -30

# which filters does selling-invoices get? (no qs = whole history loaded)
grep -h 'GET /api/data/selling-invoices ' "${L[@]}" | grep -o 'tenant="[^"]*"\|qs=[^ ]*' | paste -s -d' ' - | sed 's/ tenant=/\ntenant=/g' | sort | uniq -c | sort -rn

# slowest SQL shapes
grep -h '\[PERF\] slow query' "${L[@]}" | sed -E 's/.*slow query ([0-9]+)ms.*sql="(.{0,140}).*/\1 \2/' | sort -rn | head -30

# pool queue and event-loop blocking per minute (worst first)
grep -h '\[PERF\] minute' "${L[@]}" | grep -o 'maxPoolWaiting=[0-9]*' | sort -t= -k2 -rn | uniq -c | head
grep -h '\[PERF\] minute' "${L[@]}" | awk '{for(i=1;i<=NF;i++) if($i~/^loopLagMax=/){v=substr($i,12)+0; if(v>500) print $1, $2, $i}}'   # +0: compare as a number, not text

# cache hit/miss per list (sum over the window)
grep -h '\[PERF\] minute' "${L[@]}" | grep -o 'cache: .*' | tr ' ' '\n' | grep '=' | awk -F'[=hm/]' '{h[$1]+=$2; m[$1]+=$4} END{for(k in h) print k, h[k]"h", m[k]"m"}'

# duplicate requests: same user, same path, same second
grep -h ' 200 ' "${L[@]}" | grep ' GET ' | sed -E 's/^([^ ]{19})[^ ]* .* GET ([^ ]+) .*user=([^ ]+).*/\1 \2 \3/' | sort | uniq -c | awk '$1>1{print $3}' | sort | uniq -c | sort -rn

# auth: refresh race (many 401 refresh in the same second) and logouts
grep -hE 'reuse detected|Refresh token not found' "${L[@]}" | cut -c1-19 | uniq -c | sort -rn | head
grep -hc 'User logged out' "${L[@]}"

# every 5xx / aborted request / ERROR line
grep -hE ' 5[0-9]{2} | aborted |ERROR' "${L[@]}"

# memory trend (leak check): rssMb per hour
grep -h '\[PERF\] minute' "${L[@]}" | awk '{for(i=1;i<=NF;i++) if($i~/^rssMb=/) print substr($1,1,13), substr($i,7)}' | sort -u -k1,1
```

## Results

**Window analysed:** Render exports 2026-11-28 21:04 → 11-30 12:26 UTC (~39 h, 7,506 unique lines, 2,873 requests:
oneDollar 2,169, Ehssan 183, Action Zone 64, rivo testing 54). Missing: 11-30 08:44–09:12, 09:18–11:54, 12:01–12:26.
Diagnostics on (`db=` / `kb=` on every request line). Both days show the same shapes, so collection can stop.
All numbers are before PERF-BAL-1 step 1 and PERF-BOOT-1.

### The 11-26 fixes are live

- Duplicate fetches: every `selling-invoices` / `buying-invoices` request carries a date filter (no line without `qs=`).
- `/projects`: 7 calls, all 200, no 403.
- Refresh race: no `Refresh token not found` bursts; 5 refresh 401s, 3 logouts.
- No 5xx, no aborted requests, no `23505`, `40P01` or timeouts (also covers the PG-MIG-4-AFTER watch for this window).

### oneDollar per endpoint (200 responses, median / p90)

| Endpoint | 11-29 (n) | 11-29 | 11-30 (n) | 11-30 | DB median 11-29 |
|---|---|---|---|---|---|
| selling-invoices | 114 | 1.0 s / 7.9 s | 32 | 1.1 s / 13.7 s | 1.0 s |
| customers | 94 | 4.0 s / 7.8 s | 27 | 4.4 s / 8.0 s | 2.0 s |
| suppliers | 62 | 4.6 s / 13.4 s | 18 | 7.2 s / 15.6 s | 2.6 s |
| currency-settings | 61 | 2.8 s / 4.5 s | 14 | 2.6 s / 5.4 s | 4.5 s |
| dashboard/party-balances | 5 | 13.3 s / 15.0 s | 2 | 12.0 s / 21.9 s | 11.4 s |
| products/catalog (641 kb) | 395 | 0.9 s / 3.2 s | 91 | 0.9 s / 3.7 s | 0.3 s |
| buying-invoices | 29 | 1.3 s / 4.5 s | 9 | 0.6 s / 2.2 s | 1.3 s |
| sync/bootstrap (6.8 MB) | 15 | 8–18 s | 0 | – | 17–46 s (sum) |

Other tenants: median 20 ms, p90 0.6 s. selling-invoices dropped from a 7.0 s median (11-23) to ~1 s;
its p90 comes from bursts when suppliers, catalog and bootstrap run at the same time.

### Answers to the success criteria

- **Full offline download every 14 min ([PERF-BOOT-1](perf-bootstrap-refresh.md), fixed in code).** 15
  `sync/bootstrap` calls by one session on 11-29, 16:33 → 19:06, 6.8 MB each; top source of slow queries (260) and of
  the worst event-loop stalls (4.5 s at 19:01, 4.4 s at 19:06, 4.3 s at 17:25). Cause: the login effect re-ran on each
  token refresh.
- **Time is in Postgres, not the pool.** Most slow queries ran with `poolWaiting=0` (887 of 1,328 on 11-29);
  `maxPoolWaiting > 0` in 226 of 2,157 minutes, during bootstrap and `currency-settings` bursts. Pool size /
  fan-out (fix 5) is not needed.
- **The slow SQL reads invoice history:** `invoice_items` (22), `invoice_currency_amounts` (21), `invoice_tenders` (16),
  buying-invoice child tables (18). customers / suppliers / party-balances / currency-settings return 0–17 kb
  after reading every invoice of the tenant (cause and fix: [PERF-BAL-1](perf-party-balances.md)).
- **Event loop:** besides bootstrap, stalls of 2.6–4.9 s line up with customers / suppliers calls or a 641 kb
  catalog response (e.g. 09:30 and 06:00 on 11-29, 11:54 on 11-30), so one heavy tenant does block the others.
  At 11-29 06:00 the hourly `cleanExpiredTokens` cron run was skipped (`missed execution`); it catches up next hour.
- **Cache:** `products:list` 151 hits / 435 misses (~26 %); other lists ~30 %. Redis calls take ~5–30 ms
  (Frankfurt move is live). The TTL is not in the log; raise 60 → 600 next (fix 3).
- **Duplicates:** 10 same-user / same-second `selling-invoices` pairs (dashboard KPI + chart, known, not a bug).
- **Memory:** RSS 134–215 MB, heap 41–114 MB over both days, back down after each peak. No leak.
- **Errors:** no 5xx, no `23505`, `40P01` or timeouts. Three 422 "Exchange rates changed" on `POST selling-invoices`
  (11-29 15:06, same user, 40 s apart): the snapshot rule working; check that the UI tells the user to reload.
  70 `GET products/catalog 401`: the catalog poll fires with an expired token just before a refresh (low).
- **Not answered:** history counts (query not run on prod yet); many slow-query lines are cut off before `from`,
  so their table is unknown.

### Fix tickets

0. **[PERF-BOOT-1](perf-bootstrap-refresh.md)** — stop the 14-min full offline download (deployed, rhythm gone;
   login `sync/changes` pull not seen yet).
1. bound selling / buying invoices — both ~1 s median now; keep as [INV-PAGE-1](later-tickets.md).
2. **[PERF-BAL-1](perf-party-balances.md)** — party balances and currency delete check without the full history
   (steps 1–3 deployed; customers / suppliers / currency-settings meet their targets, party-balances 2.0 s still open).
3. Redis TTL 60 → 600 (Deploy log row, then compare `cache:` hits).
4. catalog payload (641 kb, 99 calls in 13 h) — after PERF-BAL-1.
5. pool size — not needed (see above).

### Second window — after PERF-BOOT-1 and PERF-BAL-1 (2026-12-05 23:02 → 12-07 18:37 UTC, ~43 h)

`renderlogs.md` export, 8,882 lines, 2,551 `[PERF] minute` lines. Requests per tenant: oneDollar 2,529, Ehssan 1,149,
Action Zone 386, rivo testing 141, Super Admin Control 68.

| oneDollar endpoint (200) | 11-29 median | now median / p90 | n |
|---|---|---|---|
| customers | 4.0 s | **0.24 s** / 0.95 s | 134 |
| suppliers | 4.6 s | **0.23 s** / 1.0 s | 66 |
| currency-settings | 2.8 s | **0.26 s** / 1.0 s | 87 |
| dashboard/party-balances | 13.3 s | **2.0 s** / 2.6 s | 14 |
| selling-invoices | 1.0 s | 0.76 s / 5.0 s | 208 |
| buying-invoices | 1.3 s | 0.22 s / 0.96 s | 51 |
| products/catalog | 0.9 s | 0.89 s / 1.5 s | 563 |
| sync/bootstrap | 15 calls | **0 calls** | – |

- **Healthy:** no 5xx, no aborted requests, no `23505`, `40P01` or timeouts; no `/projects 403`; no refresh-race
  bursts (31 refresh 401s spread out, 17 logouts). The 401s are expired tokens; the 422s are one "Amount exceeds
  available balance" and one "Publication date/time is required". The 20 403s:
  - 8 super admin opening tenant pages, 2 a rivo testing owner on super-admin release notes — expected.
  - **10 oneDollar admin (`1571a1ad`) `GET /partners` ("Role cannot see partners") — not expected:** a screen
    asks for partners without checking `SEE.partners` first (same pattern as the old `/projects 403`). Find the
    caller in the web app and skip the query when the role cannot see partners.
- **Event loop — not fixed:** 32 minutes with `loopLagMax` > 500 ms, **21 of them > 2 s**, worst **3.8 s** at
  12-07 07:31 (same minute: oneDollar `selling-invoices` 8.2 s for 9 kb with 3.5 s in the DB, heap 80 MB,
  RSS 180 MB). A minute line at `hh:mm:36` covers the 60 s before it. Requests over 1 s inside the 21 > 2 s
  minutes (minutes / calls): `selling-invoices` 20 / 51, `products` 13 / 13, `products/catalog` 12 / 19,
  **`party-balances` 12 / 12 (12 of its 14 calls)**, `inventory` 11 / 11, `products/notifications` 10 / 12.
  Example: 12-06 14:36:43
  `GET /inventory` 2.6 s, 1,368 kb → 3.6 s stall in the 14:37 minute line. Keep the diagnostics until the
  stall fix ticket is written from these minutes.
- **Pool:** `maxPoolWaiting` 0 in 2,467 of 2,551 minutes, worst 14. 452 of 520 slow queries ran with `poolWaiting=0`.
- **Memory:** RSS 118–186 MB, heap 39–80 MB; peaks in the stall minutes, back to ~125–155 MB after. No leak.
- **Bug found and fixed (2026-12-11):** `GET /reports/watch` answered 409 (`filterQuery: unsupported field
  "remainingAmount" on invoices`): `loadOutstandingSales` in `shared/reportAi/tools.ts` still filtered on the Mongo
  top-level field. Test: `src/test/reportTools.pg.test.ts`.
- **Still open:**
  - party-balances 2.0 s: the SQL totals query itself is slow on prod (1.3–2.8 s, `poolWaiting=0`) — see
    [PERF-BAL-1 → Open](perf-party-balances.md).
  - Big payloads in the stall minutes: `products/catalog` 563 oneDollar calls — user 4f14e300 483 × 642 kb (up to
    43 / h: two 5-min polls 8 s apart, two devices or tabs, plus navigation fetches), 1571a1ad 63 × 536 kb,
    01d18f75 17 × 642 kb; and `GET /inventory` 191 × **1,368 kb**, never with a filter (`qs=`). Look at both in
    fix ticket 4, inventory first.
  - Cache `products:list` 221 hits / 511 misses (~30 %): TTL still looks like 60 s → fix ticket 3 not done yet.
  - Bursts where trivial SQL is slow (`count(*)` on customers 5.7 s, `offline_sync_states` 2.8 s) with
    `poolWaiting=0`, clustered at 12-06 10:10 and 12-07 11:20 / 12:20: check the Render Postgres metrics
    (CPU / IO) for those minutes.
  - `sync/changes` never called (see [PERF-BOOT-1](perf-bootstrap-refresh.md)).

## Removal checklist (after the analysis)

- [ ] Delete `services/api-store-platform/src/shared/perfDiagnostics.ts` and `src/test/perfDiagnostics.test.ts`.
- [ ] `src/middleware/middleware.ts`: remove the `perfDiagnostics` import, `db` and `cacheMs` on `RequestStore`,
      `getRequestStore` (if unused), `trackRequestStart/End`, `requestDiagnosticFields`, and restore
      `response.statusCode >= 400 && \`req=…\``.
- [ ] `src/db/index.ts`: back to `instance ??= createDb()`; remove the two imports.
- [ ] `src/shared/cache/redisCache.ts`: remove `timeCacheCall(…)` wrappers (3) and `trackCacheLookup`, and the import.
- [ ] `src/test/setup.ts`: remove the `PERF_DIAGNOSTICS = ''` line.
- [ ] Render and local `.env`: delete `PERF_DIAGNOSTICS`.
- [ ] Delete `perf-logs/` and this ticket (lasting findings into fix tickets / `docs/reference/*`).
