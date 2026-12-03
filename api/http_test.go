package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// End-to-end over HTTP: the real routes against the seeded database. These
// tests write to people.weekly_hours and restore the original value on exit.

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		t.Skip("DATABASE_URL not set")
	}
	db, err := pgxpool.New(context.Background(), dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(db.Close)
	srv := httptest.NewServer((&server{db: db}).routes())
	t.Cleanup(srv.Close)
	return srv
}

func do(t *testing.T, method, url, body string) (int, []byte) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, b
}

// Dee is on page one ordered by name, and over capacity in w/c 2026-01-05.
const deeID = 4

func deeWeek(t *testing.T, srv *httptest.Server) personCapacity {
	t.Helper()
	status, body := do(t, "GET", srv.URL+"/api/capacity?from=2026-01-05&to=2026-01-11&limit=10", "")
	if status != http.StatusOK {
		t.Fatalf("GET capacity: %d %s", status, body)
	}
	var resp capacityResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	for _, p := range resp.People {
		if p.ID == deeID {
			return p
		}
	}
	t.Fatalf("Dee not in response")
	return personCapacity{}
}

func TestEditCapacityRoundTrip(t *testing.T) {
	srv := newTestServer(t)

	before := deeWeek(t, srv)
	if before.WeeklyHours != 40 || before.Allocated[0] != 45 {
		t.Fatalf("seed changed? Dee = %v/%v, want 45/40", before.Allocated[0], before.WeeklyHours)
	}
	t.Cleanup(func() {
		do(t, "PATCH", srv.URL+"/api/people/4", `{"weekly_hours": 40}`)
	})

	status, body := do(t, "PATCH", srv.URL+"/api/people/4", `{"weekly_hours": 48}`)
	if status != http.StatusOK {
		t.Fatalf("PATCH: %d %s", status, body)
	}
	var p personResponse
	if err := json.Unmarshal(body, &p); err != nil {
		t.Fatal(err)
	}
	if p != (personResponse{ID: deeID, Name: "Dee Okafor", WeeklyHours: 48}) {
		t.Errorf("PATCH returned %+v", p)
	}

	after := deeWeek(t, srv)
	if after.WeeklyHours != 48 {
		t.Errorf("GET after PATCH: capacity %v, want 48", after.WeeklyHours)
	}
	// The grid relies on this: editing capacity never changes allocations.
	if after.Allocated[0] != before.Allocated[0] {
		t.Errorf("allocation changed from %v to %v", before.Allocated[0], after.Allocated[0])
	}
}

func TestHTTPErrors(t *testing.T) {
	srv := newTestServer(t)

	tests := []struct {
		name, method, path, body string
		status                   int
	}{
		{"capacity without range", "GET", "/api/capacity", "", 400},
		{"capacity reversed range", "GET", "/api/capacity?from=2026-02-01&to=2026-01-01", "", 400},
		{"capacity bad limit", "GET", "/api/capacity?from=2026-01-01&to=2026-01-31&limit=abc", "", 400},
		{"patch unknown person", "PATCH", "/api/people/999999", `{"weekly_hours": 10}`, 404},
		{"patch non-numeric id", "PATCH", "/api/people/abc", `{"weekly_hours": 10}`, 400},
		{"patch out of range", "PATCH", "/api/people/4", `{"weekly_hours": 500}`, 400},
		{"patch missing field", "PATCH", "/api/people/4", `{}`, 400},
		{"wrong method", "POST", "/api/people/4", `{"weekly_hours": 10}`, 405},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			status, body := do(t, tt.method, srv.URL+tt.path, tt.body)
			if status != tt.status {
				t.Fatalf("status %d, want %d (%s)", status, tt.status, body)
			}
			if status == 405 {
				return // ServeMux's own response, not ours
			}
			var e struct {
				Error string `json:"error"`
			}
			if err := json.Unmarshal(body, &e); err != nil || e.Error == "" {
				t.Errorf("want a JSON error body, got %s", body)
			}
		})
	}

	// None of the rejected PATCHes may have changed anything.
	if got := deeWeek(t, srv).WeeklyHours; got != 40 {
		t.Errorf("Dee capacity is %v after rejected requests, want 40", got)
	}
}
