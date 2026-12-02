// Calendar dates as 'YYYY-MM-DD' strings. All maths is done in UTC so a
// manager's time zone or a DST change can never shift a date by a day.

const DAY_MS = 24 * 60 * 60 * 1000

function parse(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function isValidDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && format(parse(date)) === date
}

export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS))
}

/** Monday of the ISO week containing `date`. */
export function mondayOf(date: string): string {
  const daysSinceMonday = (parse(date).getUTCDay() + 6) % 7
  return addDays(date, -daysSinceMonday)
}

/** Today in the manager's own time zone, as a calendar date. */
export function today(now: Date = new Date()): string {
  const local = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
  return format(local)
}

/** '2025-12-29' → '29 Dec 2025'. */
export function formatDay(date: string): string {
  return parse(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** '2025-12-29' → '29 Dec'. */
export function formatShortDay(date: string): string {
  return parse(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
