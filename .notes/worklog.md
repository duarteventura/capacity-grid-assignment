# Worklog

Running notes on how this got built — decisions, assumptions, dead ends, and anything
left unfinished. Append as you go; a line or two per entry is right.

---

## Data checks (before writing code)

- `hours_per_day` values are small (0.125–1.0) and many assignment rows are exact
  copies (same person, project, dates, rate — up to 14 copies). Summing every row,
  weekdays only, gives plausible totals (Ana Ferreira = exactly 40h in w/c 2025-12-29,
  Dee Okafor = 45h/40h in w/c 2026-01-05). De-duplicating gives ~3–8h/week for everyone,
  which can't be right for a capacity tool. Decision: treat rows as independent
  allocations and sum them all. Flagged as a question for the data owners.
- Counting weekends would turn Ana's 40h into 56h; assignments like 2025-12-29..2026-01-04
  end on a Sunday. Decision: allocation accrues on Mon–Fri only.
- Eli Nakamura has `weekly_hours = 0` but 20h allocated in w/c 2026-01-05: any
  allocation against zero capacity is over-allocated; never divide by capacity.
- No end_date < start_date rows, no weekend starts. Data spans 2025-06-02 .. 2027-01-03.
- Public holidays (e.g. 2026-01-01) are not modelled anywhere; they count as working days.

## Spec review (with the human, before writing code)

Nothing in README/CLAUDE.md/schema mentions working days, weekends, holidays, full/part
time, teams, or project budgets. Everything below is an assumption, not a spec.

- Re-verified the data claims above against the seed: 109,369 of 126,195 assignment rows
  are exact copies (8,413 groups, max 14 copies). Copies follow the rate: every 0.125 /
  0.3125 / 0.375 group has exactly 14 copies, 0.625 / 0.75 / 1.0 never repeat. Looks like
  larger allocations split into 14 pieces; summing all rows gives round totals.
- Tried reading `hours_per_day` as a fraction of an 8h day (dedupe, ×8): Ana 60h, Dee 67.5h.
  Not round, rejected. Rows are taken as hours and all summed.
- 46,665 assignments end on Sat/Sun, none start on one.
- `weekly_hours` = the person's time budget for every week. `hours_per_day` = hours on
  that project on each working day. Working days are **missing from the data**; assume 5,
  Mon–Fri, no holidays or leave.
- Weeks are ISO (Monday start). A requested range is widened to whole Mon–Sun weeks.
- Team = everyone in `people` (no team/manager data). People are on several projects,
  sometimes at once (Dee: Atlas + Corvus in w/c 2026-01-05); allocation is summed across them.
- Grid colours: allocated > capacity = red (over), allocated < capacity = green (has room
  for more work), equal = neutral. 0h capacity with any allocation is over; never divide.
- `weekly_hours` has no dates, so an edit applies to every week, past ones included.
  Treat an edit as the manager approving overtime, or putting someone on leave / taking
  them off the team. Even that isn't really right: leave and overtime are temporary.
  Proper fix is effective-dated capacity (a `(person_id, effective_from, weekly_hours)`
  table, end derived from the next row). Not built: schema is fixed input and the
  reviewers rebuild with their own copy. Flagged only.
- Correction to the "not round, rejected" entry above: two people prove nothing. Re-checked
  on every 10th person, all booked weeks (1,356 person-weeks). Literal reading: allocation
  equals weekly_hours exactly in 14.2% (part-timers included), ≥150% in 6.9%.
  Fraction-of-day reading: exact in 0.4%, ≥150% in 25.7%. Literal reading stays. Still
  unexplained: literal median allocated/capacity is 0.60.
- Odd rates (0.3125 ×14, 0.625 ×1) are one booking: Dee, Corvus, Wed–Fri 2026-01-07→09 =
  exactly 5.0h/day. Same "14 equal pieces + remainder" split as Ana's 8h/day. Not bad data;
  a precision check. Sum in numeric, never round or dedupe.
- Assignment ids 1–10 are hand-made edge cases for people 1–5 (Ana weekend, Bo cross-week,
  Cem part-time single day, Dee overlap + precision, Eli zero capacity), all inside the
  default range in App.tsx. Bulk data starts at id 11. These are the test fixtures.
- **Decision changed (human's call): allocation counts on all 7 days, not Mon–Fri.**
  Assignments run 1–14 days from a Monday (63% longer than a week) with nothing marking
  days off, so the only literal reading is hours_per_day on every date in the range.
  Imposing a working week would be an invented rule. Cost, knowingly accepted: the
  data fits Mon–Fri better (exact match to weekly_hours 14.2% vs 2.7%), and the planted
  cases change: Ana w/c 2025-12-29 = 56/40 (40 under Mon–Fri), Bo w/c 2026-01-05 = 48/40
  (32 under Mon–Fri). Dee 45/40 and Eli 20/0 are the same either way. The rule lives
  in one place in capacitySQL.
- Weekend end dates are not an anomaly: random 4–14 day lengths from a Monday.

## Capacity endpoint

- Shape: `weeks[]` once, then per person `weekly_hours` once + `allocated[]` aligned to
  `weeks`. Capacity is undated, so repeating it per week would suggest it can vary.
  Over/under is not in the payload: it is one comparison, and leaving it to the client means
  a capacity edit never invalidates allocations (they don't depend on capacity).
- Paged by person (`limit` default 50, max 500, ordered by name) with `total`; range capped
  at 105 weeks (~2 years). Production is thousands of people, so the page bounds the work.
  Whole roster × whole data span (500 × 84 weeks) is 0.4s / 130KB; a 50-person quarter 12ms.
- Allocation expands each assignment into days and regroups by ISO week in SQL, summing
  `numeric` and casting to float only at the end, so Dee's 14×0.3125 + 0.625 stays exactly 5.
- Verified: Ana 56/0/30, Bo 0/48/8, Cem 0/4/12, Dee 0/45/40, Eli 0/20/0 for weeks
  2025-12-29, 2026-01-05, 2026-01-12.
- Tests: `docker compose exec api go test ./...` (the api image is the Go toolchain with the
  source at /src and DATABASE_URL set). The DB test pins the five planted people; checked it
  fails if the Mon–Fri filter comes back (Ana 40, Bo 32).

## PATCH /api/people/{id}

- Body `{"weekly_hours": n}`, returns the stored person. Validation lives here because the
  schema has no CHECKs: 0–168 (hours in a week), quarter-hour steps, unknown fields and
  trailing JSON rejected, missing field is an error rather than a silent 0.
- Quarter-hour steps are my call, not the spec's: seed values are all whole numbers, and
  0.25 keeps "37.5" possible without inviting 37.4999.
- Overwrites the single undated value, so the change applies to every week, past included
  (see spec-review notes for why that's wrong and what the fix would be).

## Grid

- Over/under rule lives in one function (`web/src/status.ts`); it compares, never divides.
  0h booked against 0h capacity is neutral, not green: nothing to offer, nothing wrong.
- Every cell carries text ("16h over", "32h free", "full") so status doesn't rely on colour.
- First screenshot: almost every cell is green (most person-weeks are under), so a pale red
  got lost. Made red stronger and added a red edge; green kept soft. Over is what a manager
  must not miss; "free" is secondary.
- Previous data stays on screen (dimmed) while a new range or page loads; a failed load
  shows the error with a retry button, without blanking what was there.
- Dates are handled as YYYY-MM-DD strings with UTC maths (`dates.ts`), so a manager's
  time zone can't shift a week.
- Range: opens on this week + 5 (managers look ahead: "before the week starts"), range kept
  in the URL so a view can be shared or bookmarked. Week buttons shift both ends by 7 days.
  Free From/To pickers; the note under them states the whole Mon–Sun span actually shown.
  Invalid ranges (reversed, > 105 weeks, half-typed) show why and keep the last good grid
  instead of firing a request that would 400.
- Trade-off: the default range (today, 2026-12-02) is not where the planted Ana–Eli cases
  live; they show 0h there. `/?from=2025-12-29&to=2026-01-16` opens them. The scaffold's
  App.tsx used that fixed range; replaced because a planning tool should open on now.

## Editing weekly hours

- After-save strategy: patch what's on screen with the value the PATCH returns; no refetch.
  Safe because allocations don't depend on capacity, so the one changed number is the
  only thing that can change, and every cell's colour is re-derived from it.
- Not optimistic: the old value stays until the server confirms. A failed save keeps the
  editor open with what the manager typed, says why, and states the value still stored
  ("Fatima Al-Rashid still has 44h"). 5xx gets a plain "try again"; 4xx shows the API's
  reason; network failure says the server couldn't be reached.
- Race handled: a range/page load already in flight when a save lands could carry the old
  value back. Loads and saves take ticks from one counter; a save newer than the load wins
  (`savedHours.ts`).
- Tried: browser-native number validation (min/max/step). It blocked submit silently and
  left the previous error on screen. Switched to `noValidate` + the same rules in code.
- Tried: editor inline in the cell. Widened the column and shifted every row on open.
  Now a popover anchored to the cell, with the person's name in it since it covers the name.
- Verified in headless Chromium: 42h on 20h flips red→green on saving 44h with zero
  refetches; intercepted 500 and aborted request both keep the old value; reload shows the
  saved value. Test person restored to 20h after.
- Not handled: two managers editing the same person (last write wins, no conflict check).

## Frontend tests

- `docker compose exec web npm test`. Covered: the over/under rule (planted cases and 0h),
  ISO-week maths incl. a year boundary, DST and the manager's local "today", range limits,
  the save-vs-load race, and the edit flow (recolour with no refetch; failed save keeps both
  the stored and the typed value; API reason shown for a 400).
- Used `fireEvent`, not user-event: it isn't installed and wasn't worth a new dependency.
- Noticed: a 400 surfaces the API text "weekly_hours must be…" with the field name. Only
  reachable if the client-side check is bypassed, so left as is.

## More tests

- API end-to-end (`api/http_test.go`): the real routes (`routes()` extracted from main so the
  test can't drift from the server) over HTTP against the seeded db. PATCH Dee 40→48, GET
  shows 48 with allocation unchanged at 45 (the property the grid's no-refetch save relies
  on), every error path returns its code and a JSON body, rejected PATCHes change nothing.
  Writes to the shared db and restores 40 in cleanup; tests in the package run sequentially.
- Browser end-to-end (`e2e/grid_flow.py`): headless Chromium in the Playwright image,
  joined to the Compose network (run command in e2e/README.md), so no change to the fixed
  environment. Covers planted cases, week navigation, save without refetch + reload,
  failed save (intercepted 500), validation. Restores Dee to 40h on exit.
- Vite's dev server answers 403 to unknown Host headers ("web"), so the script resolves
  the service name to an IP rather than touching vite.config.ts.
- Optional by design: the Playwright image is ~1.5 GB, too heavy to make anyone pull.

## Schema proposals (docs/schema-proposals.md)

- Not applied (schema is fixed); written up with evidence. Biggest: index assignments by
  `(person_id, start_date) INCLUDE (end_date, hours_per_day)`. Current plan reads the whole
  roster's assignments in range (22,515 for a quarter) to show 50 people (2,100). Tried the
  index in a rolled-back transaction: index-only scan, page-sized reads.
- Data fact found while measuring: every booking is exactly 15 rows (14 identical + 1
  remainder, two distinct rates, no exceptions; 8,413 × 15 = 126,195), summing to ≤ 8h/day,
  with no same-project overlaps for a person. Confirms summing all rows; collapsing would
  cut the table 93%.
