# Advertisements (superadmin popup)

A superadmin writes an advertisement and sends it. Every signed-in user of an active tenant
sees it as a blocking modal until they click "I have seen". Not Newsroom: Newsroom is a page
users open themselves; an advertisement waits on screen.

Code: `apis/newsroom` (API, `/api/data/newsroom/advertisements*`), `shared/newsroom.ts`
(`ADVERTISEMENT_STATUS`, `parseAdvertisement`), web `pages/NewsroomAdvertisementsPage.tsx`
(superadmin) and `components/newsroom/AdvertisementPopup.tsx` (users, mounted in `TenantLayout`).

## Rules

- Status: `draft` → `live` → `stopped`. A stopped one can be sent again.
- **One live advertisement.** Send is refused with `ADVERTISEMENT_ALREADY_LIVE` while another is
  live; the superadmin stops it first. Enforced by a partial unique index on
  `platform.newsroom_advertisements (status) WHERE status = 'live'`, not only by the check.
- Title and text are free text in any language; only "required" and the image (http(s) URL or
  image data URL, max 1.2 MB, same rule as release notes) are checked. The web shows them with
  `dir="auto"`.
- "Seen" = one row in `platform.newsroom_user_states` (`userId`, `newsroomItemId` =
  advertisementId, `acknowledged = true`); the unique `(userId, newsroomItemId)` index makes
  two clicks one row.
- **Show again** (live only) deletes those rows for that advertisement. Editing a live
  advertisement does not reset them. **Stop** keeps them.
- **Delete** (any status, after a confirm) removes the advertisement and its "seen" rows in one
  transaction. Deleting a live one removes the popup for everyone; nothing is left to stop.
- The superadmin list leaves out `image` (a data URL can be 1.2 MB); Edit and Preview load the
  one advertisement with `GET /advertisements/:id`.
- Audience: tenant users of active tenants (`ensureNewsroomRead`). The superadmin gets `null`
  from `/current` and never sees the popup.
- Online only: the popup query is skipped offline, `newsroom/*` is never queued. A failed
  "I have seen" keeps the popup; `ADVERTISEMENT_NOT_LIVE` (stopped meanwhile) closes it.
- A user sees a newly sent advertisement on the next app load (no push / polling).

Not built: queue of several advertisements, link button, targeting by tenant / role / warehouse.
