import { describe, expect, it } from 'vitest'
import type { CapacityResponse } from './api'
import { addDays, mondayOf, today } from './dates'
import { defaultRange, rangeFromURL, rangeProblem, shiftWeeks, weekCount, wholeWeeks } from './range'
import { withSavedHours, type SavedHours } from './savedHours'
import { statusLabel, weekStatus } from './status'

describe('weekStatus', () => {
  it.each([
    // [allocated, capacity, status] — the planted seed cases first
    [56, 40, 'over'], // Ana, weekends count
    [45, 40, 'over'], // Dee, two projects
    [20, 0, 'over'], // Eli: any booking against 0h is over, and nothing divides by 0
    [32, 40, 'under'],
    [0, 40, 'under'], // nothing booked: fully available
    [40, 40, 'full'],
    [0, 0, 'none'], // no capacity, nothing booked: neutral, not green
  ] as const)('%s booked of %s is %s', (allocated, capacity, status) => {
    expect(weekStatus(allocated, capacity)).toBe(status)
  })

  it('labels cells in words so colour is not the only signal', () => {
    expect(statusLabel(56, 40)).toBe('16h over')
    expect(statusLabel(26.25, 40)).toBe('13.75h free')
    expect(statusLabel(40, 40)).toBe('full')
    expect(statusLabel(0, 0)).toBe('')
  })
})

describe('dates', () => {
  it('finds the ISO Monday, with Sunday closing the previous week', () => {
    expect(mondayOf('2026-01-07')).toBe('2026-01-05') // Wednesday
    expect(mondayOf('2026-01-05')).toBe('2026-01-05') // Monday
    expect(mondayOf('2026-01-04')).toBe('2025-12-29') // Sunday, across a year boundary
  })

  it('is unaffected by daylight-saving changes', () => {
    // Europe moves clocks on 2026-03-29; date maths must still step whole days.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(addDays('2026-10-24', 7)).toBe('2026-10-31')
  })

  it("uses the manager's calendar day, not UTC's", () => {
    // 00:30 local on 2 Dec is still 1 Dec in UTC for anyone east of Greenwich.
    expect(today(new Date(2026, 11, 2, 0, 30))).toBe('2026-12-02')
  })
})

describe('range', () => {
  it('widens to whole Monday–Sunday weeks, like the API', () => {
    expect(wholeWeeks({ from: '2025-12-31', to: '2026-01-16' })).toEqual({ from: '2025-12-29', to: '2026-01-18' })
    expect(weekCount({ from: '2025-12-31', to: '2026-01-16' })).toBe(3)
  })

  it('opens on this week and the five after it', () => {
    expect(defaultRange(new Date(2026, 11, 2))).toEqual({ from: '2026-11-30', to: '2027-01-10' })
  })

  it('moves both ends by whole weeks', () => {
    expect(shiftWeeks({ from: '2026-11-30', to: '2027-01-10' }, -1)).toEqual({ from: '2026-11-23', to: '2027-01-03' })
  })

  it('explains ranges it will not request', () => {
    expect(rangeProblem({ from: '2026-02-01', to: '2026-01-01' })).toMatch(/before the start/)
    expect(rangeProblem({ from: '2024-01-01', to: '2026-12-31' })).toMatch(/at most 105/)
    expect(rangeProblem({ from: '2026-01-0', to: '2026-01-31' })).toMatch(/both/)
    expect(rangeProblem({ from: '2026-01-01', to: '2026-01-31' })).toBeNull()
  })

  it('falls back to the default for a bad URL', () => {
    const now = new Date(2026, 11, 2)
    expect(rangeFromURL('?from=2025-12-29&to=2026-01-16', now)).toEqual({ from: '2025-12-29', to: '2026-01-16' })
    expect(rangeFromURL('?from=nope&to=2026-01-16', now)).toEqual(defaultRange(now))
    expect(rangeFromURL('', now)).toEqual(defaultRange(now))
  })
})

describe('withSavedHours', () => {
  const response: CapacityResponse = {
    from: '2025-12-29',
    to: '2026-01-04',
    weeks: ['2025-12-29'],
    total: 2,
    limit: 50,
    offset: 0,
    people: [
      { id: 1, name: 'Ana Ferreira', weekly_hours: 40, allocated: [56] },
      { id: 2, name: 'Bo Lindqvist', weekly_hours: 40, allocated: [0] },
    ],
  }

  it('keeps a save that landed after the load started', () => {
    const saved: SavedHours = new Map([[1, { hours: 60, tick: 5 }]])
    const result = withSavedHours(response, saved, 4)
    expect(result.people[0].weekly_hours).toBe(60)
    expect(result.people[1]).toBe(response.people[1])
  })

  it('trusts a load that started after the save', () => {
    const saved: SavedHours = new Map([[1, { hours: 60, tick: 3 }]])
    expect(withSavedHours(response, saved, 4)).toBe(response)
  })
})
