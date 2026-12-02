import { useEffect, useState } from 'react'
import { formatDay } from './dates'
import { defaultRange, rangeProblem, shiftWeeks, weekCount, wholeWeeks, type Range } from './range'

type Props = {
  range: Range
  onChange: (range: Range) => void
}

// Week-by-week navigation plus a free date range. The grid works in whole
// weeks, so the line underneath says which Monday–Sunday span is shown.
export function RangeControls({ range, onChange }: Props) {
  // Draft values let a manager type an incomplete or temporarily invalid date
  // without the grid reloading on every keystroke.
  const [draft, setDraft] = useState(range)
  useEffect(() => setDraft(range), [range])

  const problem = rangeProblem(draft)
  const shown = wholeWeeks(range)
  const weeks = weekCount(range)

  function edit(next: Range) {
    setDraft(next)
    if (rangeProblem(next) === null) onChange(next)
  }

  return (
    <div className="range-controls">
      <div className="range-row">
        <div className="button-group" role="group" aria-label="Move by week">
          <button type="button" onClick={() => onChange(shiftWeeks(range, -1))}>
            ← Previous week
          </button>
          <button type="button" onClick={() => onChange(defaultRange())}>
            This week
          </button>
          <button type="button" onClick={() => onChange(shiftWeeks(range, 1))}>
            Next week →
          </button>
        </div>

        <label>
          From
          <input type="date" value={draft.from} onChange={(e) => edit({ ...draft, from: e.target.value })} />
        </label>
        <label>
          To
          <input
            type="date"
            value={draft.to}
            min={draft.from || undefined}
            onChange={(e) => edit({ ...draft, to: e.target.value })}
          />
        </label>
      </div>

      {problem ? (
        <p className="range-note range-problem" role="status">
          {problem} Still showing the previous range.
        </p>
      ) : (
        <p className="range-note">
          Showing {weeks} {weeks === 1 ? 'week' : 'weeks'}: Monday {formatDay(shown.from)} to Sunday{' '}
          {formatDay(shown.to)}
        </p>
      )}
    </div>
  )
}
