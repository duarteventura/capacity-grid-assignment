// How a person's week compares with their capacity. This is the one place the
// over/under rule lives; the grid only renders what it returns.

export type WeekStatus =
  /** Booked beyond capacity. Includes any booking against 0h capacity. */
  | 'over'
  /** Booked below capacity: room to take on more work. */
  | 'under'
  /** Booked exactly to capacity. */
  | 'full'
  /** No capacity and nothing booked: nothing to say. */
  | 'none'

export function weekStatus(allocated: number, capacity: number): WeekStatus {
  // Compare, never divide: capacity can be 0.
  if (allocated > capacity) return 'over'
  if (allocated < capacity) return 'under'
  return capacity === 0 ? 'none' : 'full'
}

/** Short text for a cell, so the status is readable without colour. */
export function statusLabel(allocated: number, capacity: number): string {
  switch (weekStatus(allocated, capacity)) {
    case 'over':
      return `${formatHours(allocated - capacity)} over`
    case 'under':
      return `${formatHours(capacity - allocated)} free`
    case 'full':
      return 'full'
    case 'none':
      return ''
  }
}

/** 40 → "40h", 26.25 → "26.25h", 37.5 → "37.5h". */
export function formatHours(hours: number): string {
  return `${Number(hours.toFixed(2))}h`
}
