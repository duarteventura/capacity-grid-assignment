package main

import (
	"context"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestParseRangeWidensToWholeWeeks(t *testing.T) {
	tests := []struct {
		name, from, to   string
		wantFrom, wantTo string
		wantWeeks        int
	}{
		{"mid-week to mid-week", "2026-01-07", "2026-01-14", "2026-01-05", "2026-01-18", 2},
		{"single day", "2026-01-07", "2026-01-07", "2026-01-05", "2026-01-11", 1},
		{"already whole weeks", "2026-01-05", "2026-01-11", "2026-01-05", "2026-01-11", 1},
		{"sunday belongs to the week before", "2026-01-04", "2026-01-04", "2025-12-29", "2026-01-04", 1},
		{"across a year boundary", "2025-12-31", "2026-01-01", "2025-12-29", "2026-01-04", 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			from, to, err := parseRange(tt.from, tt.to)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got := from.Format(dateLayout); got != tt.wantFrom {
				t.Errorf("from = %s, want %s", got, tt.wantFrom)
			}
			if got := to.Format(dateLayout); got != tt.wantTo {
				t.Errorf("to = %s, want %s", got, tt.wantTo)
			}
			if got := len(weekStarts(from, to)); got != tt.wantWeeks {
				t.Errorf("weeks = %d, want %d", got, tt.wantWeeks)
			}
		})
	}
}

func TestParseRangeRejectsBadInput(t *testing.T) {
	tests := []struct{ name, from, to string }{
		{"missing from", "", "2026-01-01"},
		{"missing to", "2026-01-01", ""},
		{"not a date", "yesterday", "2026-01-01"},
		{"impossible date", "2026-02-30", "2026-03-01"},
		{"reversed", "2026-02-01", "2026-01-01"},
		{"too long", "2024-01-01", "2026-12-31"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, _, err := parseRange(tt.from, tt.to); err == nil {
				t.Errorf("parseRange(%q, %q) succeeded, want error", tt.from, tt.to)
			}
		})
	}
}

// TestCapacityPlantedCases pins the hand-made scenarios at the start of the
// seed (assignment ids 1–10, people 1–5). Each one exercises a rule: weekends
// count, a booking splits across weeks, part-timers, overlapping projects with
// odd rates, and zero capacity. Needs the seeded database; skipped without it.
func TestCapacityPlantedCases(t *testing.T) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer db.Close()
	s := &server{db: db}

	from, to, err := parseRange("2025-12-29", "2026-01-16")
	if err != nil {
		t.Fatal(err)
	}
	resp, err := s.capacity(ctx, from, to, maxLimit, 0)
	if err != nil {
		t.Fatalf("capacity: %v", err)
	}

	if want := []string{"2025-12-29", "2026-01-05", "2026-01-12"}; !reflect.DeepEqual(resp.Weeks, want) {
		t.Fatalf("weeks = %v, want %v", resp.Weeks, want)
	}

	want := map[string]struct {
		capacity  float64
		allocated []float64
	}{
		"Ana Ferreira": {40, []float64{56, 0, 30}}, // Mon→Sun booking: weekends count
		"Bo Lindqvist": {40, []float64{0, 48, 8}},  // Fri→Mon booking split across weeks
		"Cem Aydin":    {20, []float64{0, 4, 12}},  // part-timer, single-day booking
		"Dee Okafor":   {40, []float64{0, 45, 40}}, // two projects at once; 14×0.3125+0.625 = 5h/day
		"Eli Nakamura": {0, []float64{0, 20, 0}},   // booked with zero capacity
	}
	seen := 0
	for _, p := range resp.People {
		w, ok := want[p.Name]
		if !ok {
			continue
		}
		seen++
		if p.WeeklyHours != w.capacity {
			t.Errorf("%s capacity = %v, want %v", p.Name, p.WeeklyHours, w.capacity)
		}
		if !reflect.DeepEqual(p.Allocated, w.allocated) {
			t.Errorf("%s allocated = %v, want %v", p.Name, p.Allocated, w.allocated)
		}
	}
	if seen != len(want) {
		t.Errorf("found %d of %d planted people", seen, len(want))
	}
}

func TestCapacityPaging(t *testing.T) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer db.Close()
	s := &server{db: db}

	from := time.Date(2026, 1, 5, 0, 0, 0, 0, time.UTC)
	to := from.AddDate(0, 0, 13)

	all, err := s.capacity(ctx, from, to, maxLimit, 0)
	if err != nil {
		t.Fatal(err)
	}
	page, err := s.capacity(ctx, from, to, 3, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.People) != 3 {
		t.Fatalf("page has %d people, want 3", len(page.People))
	}
	for i, p := range page.People {
		if p.ID != all.People[i+2].ID {
			t.Errorf("page[%d] = person %d, want %d", i, p.ID, all.People[i+2].ID)
		}
		if len(p.Allocated) != len(page.Weeks) {
			t.Errorf("person %d has %d values for %d weeks", p.ID, len(p.Allocated), len(page.Weeks))
		}
	}
	if page.Total != all.Total {
		t.Errorf("total = %d, want %d", page.Total, all.Total)
	}
}
