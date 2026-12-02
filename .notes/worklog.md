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
