# PERF-BOOT-1 — Full offline download repeated on every token refresh

**Type:** Bug · **Priority:** Highest (perf) · **Labels:** web, offline, performance
**Status:** fixed in code 2026-11-30 → deploy → confirm in the Render log → delete this ticket
**Source:** [perf-diagnostics.md → Results](perf-diagnostics.md#results) (Render log 2026-11-28 21:04 → 11-30 12:26)

## What the log shows

On 2026-11-29, 16:33 → 19:06, one oneDollar owner session called `GET /api/data/sync/bootstrap` 15 times,
at a steady **14-minute** rhythm (18:08, 18:22, 18:36, 18:50 …):

| per call | value |
|---|---|
| response | 6.8 MB |
| total time | 8–18 s |
| DB time (sum) | 17–46 s, 66 queries |

It was the largest source of slow queries in the window (260), and the worst event-loop stalls of the day
(4.5 s at 19:01, 4.4 s at 19:06, 4.3 s at 17:25, plus 17:28, 17:34, 17:57) are these calls, so every tenant waited.

## Cause

`web/store-platform-frontend/src/shared/hooks/useSilentRefresh.ts`: the session effect depends on `accessToken`.
The token is refreshed every 14 min (`REFRESH_INTERVAL_MS`, token lives 15 min), so the effect re-ran every 14 min
and each run called `maybeRefreshOfflineData` → `bootstrapOfflineData` → full `sync/bootstrap` download for
offline-capable tenants. Intended was a download on login (the comment says so) and at most every 3 h
(`BOOTSTRAP_REFRESH_INTERVAL_MS`).

## Fix (done in code)

- `useSilentRefresh.ts`: a ref remembers which tenant was already bootstrapped in this tab; token refreshes keep
  running `loadTenantOfflineConfig` / `initOfflineState` (local, cheap) but no longer download. Logout clears it,
  so the next login downloads again.
- Test: `src/test/useSilentRefresh.test.tsx` (fails without the fix: 2 downloads instead of 1).

- **Login refresh is a delta, not a full download** (owner decision 2026-11-30). `maybeRefreshOfflineData`
  (`offline/syncService.ts`) now calls `pullSyncChanges` when the device already has a synced copy
  (`lastSyncedAt` set); only a never-synced copy gets the full download. In the Render log a pull took 0.2–0.5 s and
  0–15 kb (2 samples) against 8–18 s and 6.8 MB. Why not drop it entirely: in online mode a lost network silently serves
  reads from the local copy, so that copy must stay fresh (prices, stock, rates).
- **`sync/changes` now also returns `userSettings`, `currencySettings` and `invoiceSettings`** (one row each, every pull;
  `loadSyncSettings` in `apis/api.controller.ts`, shared with bootstrap). Before, only a full download refreshed the
  local rates, so a delta-only refresh would have let an outage sale use stale exchange rates. The web app already
  stored them when present (`applySyncChanges`).
- Tests: `src/test/refreshOfflineDataOnLogin.dexie.test.ts` (web: pull vs. download), `sync.pg.test.ts`
  (API: settings in every pull).

Still a full download: entering offline mode, the Sync button (`runFullSync`), a never-synced copy, and the
backup-restore reset. Side effect: each full download reserves a new 500-number offline invoice block; logins no
longer burn one. If a login-time refresh fails it is not retried every 14 min any more; the Sync button or the next
login does it.

The 3-hour refresh (`startPeriodicBootstrapRefresh`, started by `useOfflineSync`) goes through the same
`maybeRefreshOfflineData`, so it now pulls deltas too. Keep it.

A pull downloads everything again when the user's warehouses changed (`warehouseScopeKey` from `sync/bootstrap`
and `sync/changes`, kept in sync meta): change pulls cannot remove a warehouse the user lost or add one they gained.
Before, the full download on every page load covered this. With changes waiting in the outbox, the pull still applies
and the next one asks again. Copies from before the key existed are downloaded once more.

**Accepted trade-off (owner 2026-12-04, pre-merge review):** `sync/changes` returns changed rows only, never
deletions. Since refreshes pull, a record deleted on the server (an entry, a customer, a brand, a unit, an expense
type) stays on an online-mode device until it presses Sync or enters offline mode; an offline balance can count a
deleted entry until then. The 500-number offline invoice block is renewed only by those same full downloads, so a
device that falls back offline on its own many times without Sync can run out ("Invoice number block exhausted").
Kept as is; options if it bites: a full download at most once a day, or deletions sent in `sync/changes`.

Pulls never overwrite settings that still have an unsynced outbox entry (`applySyncChanges`, `localStore.ts`): a rate
changed offline stays the local rate until it is pushed. The full download already refused while the outbox had items.

## Done when

- [ ] Deployed (Deploy log row in [perf-diagnostics.md](perf-diagnostics.md)).
- [ ] In the next Render log: no 14-min rhythm; `GET /api/data/sync/bootstrap` only on entering offline mode or Sync,
      logins show `GET /api/data/sync/changes` instead. Expect one extra bootstrap per offline device right after the
      deploy (no stored `warehouseScopeKey` yet), then none until a user's warehouses change.
      _Render log 2026-12-05 23:02 → 12-07 18:37: **0** `sync/bootstrap` calls (no 14-min rhythm) ✓, but also
      **0** `sync/changes` calls across 34 logins, so the login pull is not confirmed. Check before deleting: is any
      tenant still offline-capable (oneDollar was the one downloading on 11-29), and did the web deploy with this
      fix go live? Then log in once as an offline-capable user and look for `GET /api/data/sync/changes`._
- [ ] Ticket deleted.
