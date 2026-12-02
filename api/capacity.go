package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"
)

const (
	dateLayout = "2006-01-02"

	// maxWeeks caps one request at roughly two years, the longest history the
	// production page is expected to show.
	maxWeeks = 105

	defaultLimit = 50
	maxLimit     = 500
)

type capacityResponse struct {
	From   string           `json:"from"`  // Monday of the first week
	To     string           `json:"to"`    // Sunday of the last week
	Weeks  []string         `json:"weeks"` // Monday of every week, in order
	Total  int              `json:"total"` // people in the roster, for paging
	Limit  int              `json:"limit"`
	Offset int              `json:"offset"`
	People []personCapacity `json:"people"`
}

type personCapacity struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	// WeeklyHours is the person's capacity. The schema stores one undated value
	// per person, so it is the same for every week and is sent once.
	WeeklyHours float64 `json:"weekly_hours"`
	// Allocated holds hours booked per week, index-aligned with Weeks.
	Allocated []float64 `json:"allocated"`
}

// handleCapacity serves GET /api/capacity?from=YYYY-MM-DD&to=YYYY-MM-DD[&limit=&offset=]
//
// The range is widened to whole ISO weeks (Monday to Sunday). For each person
// on the requested page it returns their weekly capacity and the hours they are
// allocated in each week. Whether a week is over or under is left to the client:
// it is a plain comparison, and keeping it there means a capacity edit can be
// applied without refetching allocations, which do not depend on capacity.
func (s *server) handleCapacity(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()

	from, to, err := parseRange(q.Get("from"), q.Get("to"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	limit, err := parseIntParam(q.Get("limit"), defaultLimit, 1, maxLimit)
	if err != nil {
		writeError(w, http.StatusBadRequest, "limit: "+err.Error())
		return
	}
	offset, err := parseIntParam(q.Get("offset"), 0, 0, 1<<31-1)
	if err != nil {
		writeError(w, http.StatusBadRequest, "offset: "+err.Error())
		return
	}

	resp, err := s.capacity(r.Context(), from, to, limit, offset)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not load capacity")
		logError(r, err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// capacitySQL returns one row per (person on the page, week in the range).
//
// Allocation rules (see .notes/worklog.md for why):
//   - every assignment row counts, duplicates included;
//   - hours_per_day accrues on every calendar day from start_date to end_date,
//     weekends included: the data has no working-day or day-off information,
//     so no working week is imposed;
//   - weeks are ISO weeks, so date_trunc('week', ...) gives the Monday.
//
// Assignments are short (days to a couple of weeks), so expanding them into
// days and regrouping by week stays cheap and keeps partial weeks exact.
const capacitySQL = `
WITH page AS (
	SELECT id, name, weekly_hours
	FROM people
	ORDER BY name, id
	LIMIT $3 OFFSET $4
),
alloc AS (
	SELECT a.person_id,
	       date_trunc('week', d)::date AS week,
	       sum(a.hours_per_day)        AS hours
	FROM assignments a
	JOIN page p ON p.id = a.person_id
	CROSS JOIN LATERAL generate_series(
		GREATEST(a.start_date, $1::date),
		LEAST(a.end_date, $2::date),
		interval '1 day'
	) AS d
	WHERE a.start_date <= $2::date
	  AND a.end_date   >= $1::date
	GROUP BY 1, 2
)
SELECT p.id, p.name, p.weekly_hours::float8, coalesce(al.hours, 0)::float8
FROM page p
CROSS JOIN generate_series($1::date, $2::date, interval '7 days') AS w(week)
LEFT JOIN alloc al ON al.person_id = p.id AND al.week = w.week::date
ORDER BY p.name, p.id, w.week`

func (s *server) capacity(ctx context.Context, from, to time.Time, limit, offset int) (capacityResponse, error) {
	weeks := weekStarts(from, to)
	resp := capacityResponse{
		From:   from.Format(dateLayout),
		To:     to.Format(dateLayout),
		Weeks:  weeks,
		Limit:  limit,
		Offset: offset,
		People: []personCapacity{},
	}

	if err := s.db.QueryRow(ctx, `SELECT count(*) FROM people`).Scan(&resp.Total); err != nil {
		return resp, fmt.Errorf("count people: %w", err)
	}

	rows, err := s.db.Query(ctx, capacitySQL, resp.From, resp.To, limit, offset)
	if err != nil {
		return resp, fmt.Errorf("query capacity: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var (
			id          int
			name        string
			weeklyHours float64
			hours       float64
		)
		if err := rows.Scan(&id, &name, &weeklyHours, &hours); err != nil {
			return resp, fmt.Errorf("scan capacity: %w", err)
		}
		// Rows arrive ordered by person then week, so a new id starts a new person.
		n := len(resp.People)
		if n == 0 || resp.People[n-1].ID != id {
			resp.People = append(resp.People, personCapacity{
				ID:          id,
				Name:        name,
				WeeklyHours: weeklyHours,
				Allocated:   make([]float64, 0, len(weeks)),
			})
			n++
		}
		resp.People[n-1].Allocated = append(resp.People[n-1].Allocated, hours)
	}
	if err := rows.Err(); err != nil {
		return resp, fmt.Errorf("read capacity: %w", err)
	}
	return resp, nil
}

// parseRange parses from/to and widens them to whole ISO weeks.
func parseRange(fromStr, toStr string) (time.Time, time.Time, error) {
	if fromStr == "" || toStr == "" {
		return time.Time{}, time.Time{}, errors.New("from and to are required (YYYY-MM-DD)")
	}
	from, err := time.Parse(dateLayout, fromStr)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("from: expected YYYY-MM-DD, got %q", fromStr)
	}
	to, err := time.Parse(dateLayout, toStr)
	if err != nil {
		return time.Time{}, time.Time{}, fmt.Errorf("to: expected YYYY-MM-DD, got %q", toStr)
	}
	if to.Before(from) {
		return time.Time{}, time.Time{}, errors.New("to must not be before from")
	}

	from = mondayOf(from)
	to = mondayOf(to).AddDate(0, 0, 6)
	if weeks := len(weekStarts(from, to)); weeks > maxWeeks {
		return time.Time{}, time.Time{}, fmt.Errorf("range covers %d weeks; at most %d allowed", weeks, maxWeeks)
	}
	return from, to, nil
}

// mondayOf returns the Monday of t's ISO week.
func mondayOf(t time.Time) time.Time {
	daysSinceMonday := (int(t.Weekday()) + 6) % 7
	return t.AddDate(0, 0, -daysSinceMonday)
}

// weekStarts lists the Monday of every week from from to to.
func weekStarts(from, to time.Time) []string {
	var weeks []string
	for d := mondayOf(from); !d.After(to); d = d.AddDate(0, 0, 7) {
		weeks = append(weeks, d.Format(dateLayout))
	}
	return weeks
}

func parseIntParam(s string, def, min, max int) (int, error) {
	if s == "" {
		return def, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 0, fmt.Errorf("expected an integer, got %q", s)
	}
	if n < min || n > max {
		return 0, fmt.Errorf("must be between %d and %d", min, max)
	}
	return n, nil
}
