# ADV-1 — Superadmin advertisements: popup until the user confirms

**Goal:** a superadmin writes an advertisement and sends it. Every signed-in user of an active
tenant sees it as a modal until they click "I have seen". The superadmin can show the same
advertisement again to everyone, or stop it and send a new one.

Not Newsroom. Newsroom is a page users open themselves (unread badge clears on visit). An
advertisement waits on screen until that person confirms it. Clone the Newsroom release-note
stack (`apis/newsroom`, superadmin release-note page); no second stack.

## Superadmin

- Page next to Newsroom release notes: list, create, edit, preview, send, stop, show again.
- Fields: title, body, optional image. Preview in a modal the same way a release note is previewed.
- Title and body are free text in any language the superadmin writes. No per-language fields,
  no language check on the inputs.
- Save as draft. **Send** makes it live.
- **One live advertisement at a time.** Send is refused while another advertisement is live;
  the superadmin must **Stop** the live one first. Server enforces this (`BusinessLogicError`
  with an `errorCode`, en/ar/de text), not only the UI.
- **Stop** hides a live advertisement. Who already saw it is kept. It stays in the list as history.
- **Show again** (live advertisement only) deletes the "seen" rows for that advertisement, so
  everyone gets the popup again on their next open of Rivo.
- Editing a sent advertisement (e.g. a typo fix) does not bring the popup back. Show again does.

## Rivo user

- Online, and the live advertisement is not confirmed by this user → a modal on top of the app.
- The only way to close it is **I have seen** (button label en, ar, de). Stored per user and
  advertisement: one row `(advertisementId, userId)`, unique, so a double click counts once.
- The click is online only. If the request fails, the modal stays (a missed click must not hide
  the message forever).
- A user who joins after the send still sees it until they confirm.
- Offline: no popup, no outbox entity. It appears once back online if not confirmed.
- Audience: signed-in users of active tenants. The superadmin does not get the popup.

## Acceptance

- [ ] A user who clicks "I have seen" does not see that advertisement on the next login
- [ ] Show again makes that same user see it again
- [ ] Send is refused while another advertisement is live; works after Stop
- [ ] A stopped advertisement does not appear, also for users who never confirmed it
- [ ] Two clicks on "I have seen" store one row
- [ ] Message text in any language (e.g. Arabic body with English title) saves and displays as written
- [ ] Button label + error text in en / ar / de, `checkTranslations.mjs` green
- [ ] `documentation/openapi.yaml`, `docs/reference/*` and the matching `docs/elearning/*` file updated on ship

## Not now

Queue of several advertisements, a link button inside the advertisement, targeting one tenant /
role / warehouse, changes to Newsroom unread behavior.
