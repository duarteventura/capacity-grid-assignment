import { addDays, isValidDate, mondayOf, today } from './dates'

export type Range = { from: string; to: string }

/** Mirrors maxWeeks in api/capacity.go. */
export const MAX_WEEKS = 105

/** Weeks shown when nothing else is asked for: this week and the five after it. */
export const DEFAULT_WEEKS = 6

/** The range widened to whole Monday–Sunday weeks, as the API will return it. */
export function wholeWeeks({ from, to }: Range): Range {
  return { from: mondayOf(from), to: addDays(mondayOf(to), 6) }
}

export function weekCount(range: Range): number {
  const { from, to } = wholeWeeks(range)
  let n = 0
  for (let d = from; d <= to; d = addDays(d, 7)) n++
  return n
}

export function defaultRange(now: Date = new Date()): Range {
  const from = mondayOf(today(now))
  return { from, to: addDays(from, DEFAULT_WEEKS * 7 - 1) }
}

export function shiftWeeks(range: Range, weeks: number): Range {
  return { from: addDays(range.from, weeks * 7), to: addDays(range.to, weeks * 7) }
}

/** Why a range can't be shown, or null if it can. */
export function rangeProblem(range: Range): string | null {
  if (!isValidDate(range.from) || !isValidDate(range.to)) return 'Pick both a start and an end date.'
  if (range.to < range.from) return 'The end date is before the start date.'
  const weeks = weekCount(range)
  if (weeks > MAX_WEEKS) return `That covers ${weeks} weeks; the grid shows at most ${MAX_WEEKS} (about two years).`
  return null
}

/** Reads ?from=&to= so a view can be bookmarked or shared; falls back to the default. */
export function rangeFromURL(search: string, now: Date = new Date()): Range {
  const params = new URLSearchParams(search)
  const range = { from: params.get('from') ?? '', to: params.get('to') ?? '' }
  return rangeProblem(range) === null ? range : defaultRange(now)
}
