# Schema proposals

The schema is fixed input for this exercise, so none of this is applied. These are
the changes I'd make for the production page (thousands of people, two years of
history), each with the measurement or data fact behind it. Ordered by value.

Measured on the seed: 500 people, 12 projects, 126,195 assignment rows (12 MB).

## 1. Index assignments by person first

```sql
CREATE INDEX assignments_person_start_idx
  ON assignments (person_id, start_date) INCLUDE (end_date, hours_per_day);
```

The grid asks for one page of people (50) over a date range. Today's plan uses
`(start_date, end_date)`, reads every assignment in the range for the **whole roster**
(22,515 rows for a quarter) and then throws away all but the page's 2,100. Cost grows
with the roster, not the page.

With the index above (tried in a rolled-back transaction) the plan becomes an index-only
scan per person on the page: 42 rows × 50 people, never touching the table. At seed size
both are a few ms; at 10× the roster the current plan reads 10× more, this one the same.

It also makes the existing `(person_id)` index redundant.

## 2. Page people by keyset, not OFFSET

```sql
CREATE INDEX people_name_id_idx ON people (name, id);
-- next page: WHERE (name, id) > ($last_name, $last_id) ORDER BY name, id LIMIT 50
```

`ORDER BY name LIMIT 50 OFFSET n` sorts the whole roster on every page and gets slower the
further down you page. Fine at 500 people; not at several thousand. The API already returns
pages in `(name, id)` order, so switching to a cursor is a small change.

## 3. Store each booking once

Every booking in the seed is exactly 15 rows: 14 identical rows plus one remainder row at
a different rate. No exceptions: all 8,413 bookings have 15 rows and two distinct rates
(8,413 × 15 = 126,195). Each booking's rows add up to at most 8h a day. Collapsing to one
row per booking:

```sql
INSERT INTO assignments_v2 (person_id, project_id, start_date, end_date, hours_per_day)
SELECT person_id, project_id, start_date, end_date, sum(hours_per_day)
FROM assignments
GROUP BY person_id, project_id, start_date, end_date;   -- 8,413 rows, 93% fewer
```

…gives identical totals with 15× less to read, and makes a real duplicate detectable:

```sql
ALTER TABLE assignments_v2
  ADD CONSTRAINT one_booking UNIQUE (person_id, project_id, start_date, end_date);
```

No person has overlapping bookings on the same project in the seed, so an exclusion
constraint (`EXCLUDE USING gist (person_id WITH =, project_id WITH =, daterange(start_date,
end_date, '[]') WITH &&)`, needs `btree_gist`) would also hold, if the business wants to
forbid that. Overlaps across *different* projects must stay allowed: that is what
over-allocation is.

This needs someone who owns the data to confirm the 15-row split is an artefact and not
meaningful; it's the main open question about the data.

## 4. Constraints the API currently enforces alone

```sql
ALTER TABLE people      ADD CHECK (weekly_hours BETWEEN 0 AND 168);
ALTER TABLE assignments ADD CHECK (end_date >= start_date);
ALTER TABLE assignments ADD CHECK (hours_per_day > 0 AND hours_per_day <= 24);
ALTER TABLE people      ALTER COLUMN weekly_hours  TYPE numeric(5,2);
ALTER TABLE assignments ALTER COLUMN hours_per_day TYPE numeric(6,4);  -- keeps 0.3125
CREATE INDEX ON assignments (project_id);  -- FK without an index; needed for project views and deletes
```

The seed satisfies all of these today. Without them, any writer other than this API can
store a negative capacity or a booking that ends before it starts.

## 5. Dated capacity

`people.weekly_hours` has no dates, so editing it rewrites every past week. Overtime and
leave are temporary; a capacity change needs an effective date:

```sql
CREATE TABLE capacity_periods (
  person_id      int     NOT NULL REFERENCES people(id),
  effective_from date    NOT NULL CHECK (extract(isodow FROM effective_from) = 1), -- a Monday
  weekly_hours   numeric(5,2) NOT NULL CHECK (weekly_hours BETWEEN 0 AND 168),
  PRIMARY KEY (person_id, effective_from)
);
```

A period ends where the next one starts (`lead(effective_from) OVER (PARTITION BY
person_id ORDER BY effective_from)`), so overlaps and gaps can't exist and an edit is
one upsert on `(person_id, effective_from)`. Starting on a Monday keeps one capacity per
grid week. Backfill one row per person from today's `weekly_hours`.

## 6. Teams

There is no team or manager in the data, so "a manager's team" is everyone. A
`teams` table and `team_members (team_id, person_id, from, to)` would let the grid show
a manager their own people, which is also the cheapest way to keep pages small.

## Not proposed (yet)

- **Pre-aggregated weekly totals** (a `(person_id, week)` table kept by triggers): a page
  is already milliseconds. Worth it only if measurements at production size say so; it
  adds a second source of truth to keep correct.
- **Partitioning assignments by date**: not until tens of millions of rows.
- **A working-day calendar** (per person or per country): needed if weekends or holidays
  shouldn't count, but that is a product decision first (see DECISIONS.md), not a schema one.
