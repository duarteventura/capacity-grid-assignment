package main

import (
	"strings"
	"testing"
)

func TestDecodeWeeklyHours(t *testing.T) {
	valid := map[string]float64{
		`{"weekly_hours": 32}`:   32,
		`{"weekly_hours": 0}`:    0,
		`{"weekly_hours": 37.5}`: 37.5,
		`{"weekly_hours": 168}`:  168,
	}
	for body, want := range valid {
		got, err := decodeWeeklyHours(strings.NewReader(body))
		if err != nil {
			t.Errorf("%s: unexpected error %v", body, err)
		} else if got != want {
			t.Errorf("%s: got %v, want %v", body, got, want)
		}
	}

	invalid := []string{
		``,
		`{}`,
		`{"weekly_hours": null}`,
		`{"weekly_hours": "40"}`,
		`{"weekly_hours": -1}`,
		`{"weekly_hours": 169}`,
		`{"weekly_hours": 32.1}`,
		`{"weekly_hours": 32, "name": "x"}`,
		`{"weekly_hours": 32}{"weekly_hours": 40}`,
		`[32]`,
	}
	for _, body := range invalid {
		if got, err := decodeWeeklyHours(strings.NewReader(body)); err == nil {
			t.Errorf("%q: accepted as %v, want error", body, got)
		}
	}
}
