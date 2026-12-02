import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ApiError, updateWeeklyHours, type Person } from './api'
import { formatHours } from './status'

type Props = {
  person: Person
  onSaved: (person: Person) => void
}

/** Client-side check matching the API's rules; the server stays the authority. */
export function weeklyHoursProblem(value: string): string | null {
  if (value.trim() === '') return 'Enter the hours per week.'
  const n = Number(value)
  if (!Number.isFinite(n)) return 'Enter a number.'
  if (n < 0 || n > 168) return 'Must be between 0 and 168.'
  if (n * 4 !== Math.trunc(n * 4)) return 'Use quarter hours (e.g. 37.5).'
  return null
}

/** What to tell the manager when a save fails. */
export function saveFailureReason(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Try again.'
  if (err.status === 0) return err.message
  if (err.status === 404) return 'This person no longer exists. Reload the page.'
  if (err.status >= 500) return "The server couldn't save it. Try again."
  // 4xx: the API explains what was wrong with the value.
  const msg = err.message.charAt(0).toUpperCase() + err.message.slice(1)
  return /[.!?]$/.test(msg) ? msg : `${msg}.`
}

// Inline editor for a person's weekly hours. Saving is not optimistic: the
// grid keeps the stored value until the server confirms the new one, so a
// failed save never leaves a number on screen that isn't in the database.
export function CapacityEditor({ person, onSaved }: Props) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const editButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  function open() {
    setValue(String(person.weekly_hours))
    setError(null)
    setEditing(true)
  }

  function close() {
    setEditing(false)
    setError(null)
    // Return focus to where the manager was.
    requestAnimationFrame(() => editButtonRef.current?.focus())
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const problem = weeklyHoursProblem(value)
    if (problem) {
      setError(problem)
      return
    }
    const hours = Number(value)
    if (hours === person.weekly_hours) {
      close()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const saved = await updateWeeklyHours(person.id, hours)
      onSaved(saved)
      close()
    } catch (err) {
      setError(`Not saved. ${saveFailureReason(err)} ${person.name} still has ${formatHours(person.weekly_hours)}.`)
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !saving) close()
  }

  if (!editing) {
    return (
      <button
        ref={editButtonRef}
        type="button"
        className="capacity-button"
        onClick={open}
        aria-label={`${formatHours(person.weekly_hours)} per week for ${person.name}. Edit`}
      >
        {formatHours(person.weekly_hours)}
        <span className="capacity-edit" aria-hidden="true">
          ✎
        </span>
      </button>
    )
  }

  const errorId = `capacity-error-${person.id}`
  return (
    // noValidate: the browser's own number checks would block submit silently;
    // weeklyHoursProblem gives the same rules with a visible message.
    <form className="capacity-form" onSubmit={save} onKeyDown={onKeyDown} noValidate>
      <p className="capacity-form-title">{person.name}: hours per week</p>
      <div className="capacity-form-row">
        <input
          ref={inputRef}
          type="number"
          inputMode="decimal"
          min={0}
          max={168}
          step={0.25}
          value={value}
          disabled={saving}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Weekly hours for ${person.name}`}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
        />
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={close} disabled={saving}>
          Cancel
        </button>
      </div>
      {error ? (
        <p id={errorId} className="capacity-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="capacity-hint">Applies to every week, past ones too.</p>
      )}
    </form>
  )
}
