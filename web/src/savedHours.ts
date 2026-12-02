import type { CapacityResponse } from './api'

// After a save, the grid patches the saved weekly_hours into what it already
// has; allocations don't depend on capacity, so nothing else needs refetching.
//
// The one way that could go stale: a range or page load that was already in
// flight when the save landed may have read the old value from the database.
// Every load and save takes a tick from one clock; when a load finishes, any
// save that happened after the load started wins.

export type SavedHours = Map<number, { hours: number; tick: number }>

export function withSavedHours(data: CapacityResponse, saved: SavedHours, loadStartedTick: number): CapacityResponse {
  let changed = false
  const people = data.people.map((p) => {
    const s = saved.get(p.id)
    if (s && s.tick > loadStartedTick && s.hours !== p.weekly_hours) {
      changed = true
      return { ...p, weekly_hours: s.hours }
    }
    return p
  })
  return changed ? { ...data, people } : data
}

export function setWeeklyHours(data: CapacityResponse, id: number, hours: number): CapacityResponse {
  return {
    ...data,
    people: data.people.map((p) => (p.id === id ? { ...p, weekly_hours: hours } : p)),
  }
}
