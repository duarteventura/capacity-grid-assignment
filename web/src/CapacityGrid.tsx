import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, fetchCapacity, type CapacityResponse, type Person } from './api'
import { CapacityEditor } from './CapacityEditor'
import { formatShortDay } from './dates'
import { withSavedHours, setWeeklyHours, type SavedHours } from './savedHours'
import { formatHours, statusLabel, weekStatus } from './status'

type Props = {
  from: string
  to: string
}

const PAGE_SIZE = 50

type Load =
  | { state: 'loading'; data: CapacityResponse | null }
  | { state: 'ready'; data: CapacityResponse }
  | { state: 'error'; data: CapacityResponse | null; message: string }

// CapacityGrid renders one row per person and one column per week. Each cell
// shows hours booked that week, coloured red when over the person's capacity
// and green when under it (room for more work). People are paged; the
// production roster runs to thousands.
//
// Weekly hours are editable in place. A save patches the returned value into
// the data already on screen and every cell's colour follows from it; nothing
// is refetched, because allocations don't depend on capacity.
export function CapacityGrid({ from, to }: Props) {
  const [offset, setOffset] = useState(0)
  const [load, setLoad] = useState<Load>({ state: 'loading', data: null })
  const [retry, setRetry] = useState(0)

  // Orders loads and saves so a load already in flight can't undo a save.
  const clock = useRef(0)
  const saved = useRef<SavedHours>(new Map())

  useEffect(() => {
    const controller = new AbortController()
    const startedTick = ++clock.current
    // Keep showing the previous data while the next range loads.
    setLoad((prev) => ({ state: 'loading', data: prev.data }))
    fetchCapacity({ from, to, limit: PAGE_SIZE, offset }, controller.signal)
      .then((data) => setLoad({ state: 'ready', data: withSavedHours(data, saved.current, startedTick) }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const message = err instanceof ApiError ? err.message : 'Something went wrong loading capacity.'
        setLoad((prev) => ({ state: 'error', data: prev.data, message }))
      })
    return () => controller.abort()
  }, [from, to, offset, retry])

  const onSaved = useCallback((person: Person) => {
    saved.current.set(person.id, { hours: person.weekly_hours, tick: ++clock.current })
    setLoad((prev) => (prev.data ? { ...prev, data: setWeeklyHours(prev.data, person.id, person.weekly_hours) } : prev))
  }, [])

  const { data } = load

  return (
    <section className="grid" aria-busy={load.state === 'loading'}>
      <Legend />

      {load.state === 'error' && (
        <div className="banner banner-error" role="alert">
          <span>Couldn't load capacity: {load.message}</span>
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}

      {data === null ? (
        load.state === 'loading' && <p className="muted">Loading capacity…</p>
      ) : (
        <>
          <div className={`table-scroll${load.state === 'loading' ? ' is-stale' : ''}`}>
            <table>
              <thead>
                <tr>
                  <th scope="col" className="col-name">
                    Person
                  </th>
                  <th scope="col" className="col-capacity">
                    Capacity
                    <span className="th-sub">per week</span>
                  </th>
                  {data.weeks.map((week) => (
                    <th scope="col" key={week} className="col-week">
                      {formatShortDay(week)}
                      <span className="th-sub">{week.slice(0, 4)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.people.map((person) => (
                  <tr key={person.id}>
                    <th scope="row" className="col-name">
                      {person.name}
                    </th>
                    <td className="col-capacity">
                      <CapacityEditor person={person} onSaved={onSaved} />
                    </td>
                    {person.allocated.map((hours, i) => {
                      const status = weekStatus(hours, person.weekly_hours)
                      return (
                        <td
                          key={data.weeks[i]}
                          className={`cell cell-${status}`}
                          title={`${person.name}, week of ${formatShortDay(data.weeks[i])}: ${formatHours(hours)} booked of ${formatHours(person.weekly_hours)}`}
                        >
                          <span className="cell-hours">{formatHours(hours)}</span>
                          <span className="cell-label">{statusLabel(hours, person.weekly_hours)}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pager
            offset={data.offset}
            shown={data.people.length}
            total={data.total}
            onPage={(next) => setOffset(next)}
            pageSize={PAGE_SIZE}
          />
        </>
      )}
    </section>
  )
}

function Legend() {
  return (
    <ul className="legend" aria-label="Legend">
      <li>
        <span className="swatch cell-over" /> Over capacity
      </li>
      <li>
        <span className="swatch cell-under" /> Under capacity: room for more work
      </li>
      <li>
        <span className="swatch cell-full" /> Exactly at capacity
      </li>
    </ul>
  )
}

function Pager(props: {
  offset: number
  shown: number
  total: number
  pageSize: number
  onPage: (offset: number) => void
}) {
  const { offset, shown, total, pageSize, onPage } = props
  return (
    <nav className="pager" aria-label="People pages">
      <button type="button" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - pageSize))}>
        ← Previous {pageSize}
      </button>
      <span className="muted">
        {shown === 0 ? 'No people' : `People ${offset + 1}–${offset + shown} of ${total}`}
      </span>
      <button type="button" disabled={offset + shown >= total} onClick={() => onPage(offset + pageSize)}>
        Next {pageSize} →
      </button>
    </nav>
  )
}
