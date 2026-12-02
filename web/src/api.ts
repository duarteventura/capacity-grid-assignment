// Types and calls for the capacity API. Shapes mirror api/capacity.go and api/people.go.

export type PersonCapacity = {
  id: number
  name: string
  /** Capacity. One undated value per person, so it applies to every week. */
  weekly_hours: number
  /** Hours booked per week, index-aligned with CapacityResponse.weeks. */
  allocated: number[]
}

export type CapacityResponse = {
  /** Monday of the first week (the requested range is widened to whole weeks). */
  from: string
  /** Sunday of the last week. */
  to: string
  /** Monday of every week, in order. */
  weeks: string[]
  total: number
  limit: number
  offset: number
  people: PersonCapacity[]
}

export type Person = {
  id: number
  name: string
  weekly_hours: number
}

/** An error the API explained. `message` is written for the manager. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0)
  }
  if (!res.ok) {
    let message = `The server returned an error (${res.status}).`
    try {
      const body: unknown = await res.json()
      if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
        message = body.error
      }
    } catch {
      // Not JSON (e.g. a proxy error page); keep the generic message.
    }
    throw new ApiError(message, res.status)
  }
  return (await res.json()) as T
}

export function fetchCapacity(
  params: { from: string; to: string; limit: number; offset: number },
  signal?: AbortSignal,
): Promise<CapacityResponse> {
  const q = new URLSearchParams({
    from: params.from,
    to: params.to,
    limit: String(params.limit),
    offset: String(params.offset),
  })
  return request<CapacityResponse>(`/api/capacity?${q}`, { signal })
}

export function updateWeeklyHours(id: number, weeklyHours: number): Promise<Person> {
  return request<Person>(`/api/people/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekly_hours: weeklyHours }),
  })
}
