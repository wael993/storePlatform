# RIVO-1 — Rename "Reports" to "RIVO"

**Type:** Chore (naming)
**Priority:** Low
**Labels:** web, i18n, docs

## Summary

The Reports page is the RIVO chat. Everywhere a user or the superadmin sees "Reports", show "RIVO" instead.
Split out of PLAN-1 on 2026-12-11 by the owner.

## Docs read

- reference/report-ai.md · reference/dashboard.md · elearning/11-reports-rivo.md

## Current behavior

The page token `REPORTS`, the `/reports` route, and the `/reports/*` API carry the RIVO chat. The visible label says
"Reports" / "التقارير" / "Berichte", for example in the menu and the superadmin page list (`i18n/*/translation.json`, key `reports`)
and in the role permission text ("Can see Reports page", " صفحة التقارير", "Berichte sehen").

## Expected

1. Every visible label for this page says "RIVO" in en, ar, and de: menu, page title, superadmin page list and its description,
   role permission text, empty states, and upgrade hints added by PLAN-1.
2. Text that means reports in general (for example the RIVO subtitle "… customers, and reports") stays as it is.
3. Docs: `docs/elearning/11-reports-rivo.md` and any elearning or reference text that names the page "Reports".
4. The token `REPORTS`, routes, API paths, `SEE.reports`, and stored role permissions do **not** change.
   This is a label change only, so no migration and no backup impact.

## Non-goals

- Renaming the token, route, or API.
- A RIVO quota.

## Test plan

- `node scripts/checkTranslations.mjs` passes.
- Existing tests that assert the label text are updated to the new words.

## Acceptance criteria

- No user-visible "Reports" / "التقارير" / "Berichte" left for this page in en, ar, de.
- Roles saved before the change still open the page.
