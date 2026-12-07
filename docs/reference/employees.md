# Employees

Shipped with EMP-1. Code: `services/api-store-platform/src/apis/employee/` (`employeeBalance.ts` holds
every rule below as pure functions, tested in `src/test/employeeBalance.test.ts`), web
`src/components/employee/`. Online-only (no outbox), except the payouts, which are daily actions.

## Salary

- **Add employee** saves the first salary row (type, amount, currency, overtime rate), effective on the
  start date. No employee without a salary.
- The **salary currency is fixed** by the first row. A new row in another currency →
  `EMPLOYEE_SALARY_CURRENCY_FIXED`. A raise is a new row; older months keep their amount.
  Two rows on the same date: the one saved last wins (a same-day correction).
- Hourly pay needs a schedule (work start < end) → `EMPLOYEE_HOURLY_NEEDS_SCHEDULE`.

## Balance

```text
balance = openingAmount
        + earned in the counted months
        − Σ payouts dated on/after openingDate, in the salary currency
```

Positive = we owe him (red circle), 0 = settled (green), negative = he owes us (orange). No salary, or
pure hourly pay with no recorded day, no earned monthly month and opening 0 (`isHoursNotRecorded`) →
`balance: null`, grey circle. After a switch from monthly to hourly the earned months still show.

- **Tenant-wide.** Counts every warehouse, regardless of the user's warehouse access. (The payout table on
  the Salary tab follows the working warehouse scope like every daily-action list.)
- **Opening.** `openingDate` = the creation day (business day) for new employees; the first day of the
  ship month (2026-12) for employees that existed before. Not editable. `openingAmount` (salary currency)
  is editable on the profile; it carries what was owed before the opening date.
- **Counted months**: from the later of the opening month and the start month, through the earlier of the
  current business month and the end-date month.
- **Monthly**: each counted month adds the salary row effective on the **last day** of that month,
  owed in full from the 1st. Each unpaid leave day that falls on one of his working days removes one
  share (salary ÷ working days in that month). Sick leave, a day with no row, and a day off his
  schedule stay in the month. No working days on the schedule: the month stays whole. The share uses
  the weekday list as it is now. A planned unpaid day comes off when that day arrives.
- **Hourly**: per recorded day, regular hours × rate + overtime hours × overtime rate of the row effective
  that day. No overtime rate → overtime adds nothing.
- "Today" is the business day (`BUSINESS_TIME_ZONE`, see [business-day.md](business-day.md)).

## Payouts

A payout is an `EMPLOYEE_COST` daily action (Quick Entry, or **Add payout** on the Salary tab with the
employee locked). It leaves the chosen cash account like an expense
([cash-accounts.md](cash-accounts.md)); needs `SEE.invoicesEntriesAdd` / `Edit` / `Delete`.
List: `GET /api/data/daily-actions?employee=<id>`.

- Needs a salary first (`EMPLOYEE_NO_SALARY`): without a salary currency the payout could never be
  valued against the balance.
- Any registered currency. When it differs from the salary currency, the server stamps
  `salaryRateToPrimary` (the salary currency's settings rate) next to `exchangeRateToPrimary`:
  value in salary currency = amount ÷ `exchangeRateToPrimary` × `salaryRateToPrimary`. Snapshot:
  edits keep both rates while the currency and the employee stay (another employee → his salary
  currency's rate today); a sync replay keeps the stored rates. Quick Entry sends the salary rate from
  the device's currency settings, so an offline payout keeps the rate of the day it was entered.
- A cross-currency payout without both saved rates is broken data: never counted as 0 or valued 1 : 1.
  That employee gets `isBalanceUnavailable` (grey, "Balance unavailable", logged); the others still load.
- Sync replay refuses an employee cost with no cash account (queued as a note by the old app) or, in
  another currency, with no device salary rate → `EMPLOYEE_PAYOUT_OLD_OFFLINE_ENTRY`: enter it again.
- The old `employee_payouts` table and its endpoints are gone (migration 0013).

## Attendance

`employee_attendance`, one row per (tenant, employee, day). `GET /employees/:id/attendance?month=`,
`PUT|DELETE /employees/:id/attendance/:date`. Entered by hand.

- Saving a working day copies today's schedule (`scheduledStart`, `scheduledEnd`) and the employee's
  `countEarlyAsOvertime` onto the row. Later changes never rewrite past days.
- A future day takes leave (planned ahead) but no worked hours → `EMPLOYEE_ATTENDANCE_FUTURE_DAY`.
- In and out: out must be after in (`EMPLOYEE_ATTENDANCE_CLOCK_ORDER`, no overnight shift).
  Regular = the overlap with the schedule. Overtime = time after the end, plus time before the start
  when `countEarlyAsOvertime` is on. Non-working day: all hours are overtime.
- Worked with no times = scheduled hours. Sick leave = scheduled hours. Unpaid leave = 0 hours,
  and one working-day share off a monthly salary (see Balance).

**Team calendar** (Employees page → Attendance tab): `GET /employees/attendance?month=` returns every
employee's days. A day cell shows recorded / scheduled employees. Clicking a day lists everyone employed
that day (start ≤ day ≤ end date) with editable in / out / worked / leave; each row saves through the
same `PUT /employees/:id/attendance/:date`.

**All present**: `POST /employees/attendance/:date/all-present` inserts "worked per schedule" for every
employee employed and scheduled (working weekday) that day who has no row yet. Status "On leave" /
"Inactive" leaves someone out **today only**: the status has no history, so past days go by start and
end date. Anyone can still be recorded by hand. One insert with
`ON CONFLICT DO NOTHING`: rows already entered (leave, times) are never overwritten, a second click adds
nothing. A future day → `EMPLOYEE_ATTENDANCE_FUTURE_DAY` (it would pay hours ahead).

## Backup

Backups taken before migration 0012 restore: employee rows get opening amount 0, opening date = first
day of the restore month, early overtime off; old `employee_payouts` rows are skipped
([backup.md](backup.md)).
