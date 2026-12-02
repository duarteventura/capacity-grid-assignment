package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

// maxWeeklyHours is every hour in a week. Anything above it cannot be worked.
const maxWeeklyHours = 168

type updatePersonRequest struct {
	// A pointer so a missing field is an error, not a silent 0.
	WeeklyHours *float64 `json:"weekly_hours"`
}

type personResponse struct {
	ID          int     `json:"id"`
	Name        string  `json:"name"`
	WeeklyHours float64 `json:"weekly_hours"`
}

// handleUpdatePerson serves PATCH /api/people/{id} with body {"weekly_hours": n}.
//
// It returns the person as stored. weekly_hours has no dates in the schema, so
// the new value is the person's capacity for every week, past ones included.
// Allocations do not depend on capacity, so the grid only needs this value back
// to stay correct; it does not have to refetch the range.
func (s *server) handleUpdatePerson(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id < 1 {
		writeError(w, http.StatusBadRequest, "id must be a positive integer")
		return
	}

	hours, err := decodeWeeklyHours(http.MaxBytesReader(w, r.Body, 1<<10))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	var p personResponse
	err = s.db.QueryRow(r.Context(), `
		UPDATE people SET weekly_hours = $2
		WHERE id = $1
		RETURNING id, name, weekly_hours::float8`,
		id, hours,
	).Scan(&p.ID, &p.Name, &p.WeeklyHours)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "person not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not save weekly hours")
		logError(r, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// decodeWeeklyHours reads and validates the PATCH body. The schema has no
// CHECK constraints, so this is the only guard on what gets stored.
func decodeWeeklyHours(body io.Reader) (float64, error) {
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()

	var req updatePersonRequest
	if err := dec.Decode(&req); err != nil {
		return 0, errors.New(`body must be JSON like {"weekly_hours": 32}`)
	}
	if dec.More() {
		return 0, errors.New("body must contain a single JSON object")
	}
	if req.WeeklyHours == nil {
		return 0, errors.New("weekly_hours is required")
	}
	h := *req.WeeklyHours
	if math.IsNaN(h) || h < 0 || h > maxWeeklyHours {
		return 0, fmt.Errorf("weekly_hours must be between 0 and %d", maxWeeklyHours)
	}
	// Quarter hours are fine-grained enough for planning and keep values readable.
	if h*4 != math.Trunc(h*4) {
		return 0, errors.New("weekly_hours must be in steps of 0.25")
	}
	return h, nil
}
