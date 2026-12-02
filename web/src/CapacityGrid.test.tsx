import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CapacityResponse } from './api'
import { CapacityGrid } from './CapacityGrid'

const capacity: CapacityResponse = {
  from: '2026-01-05',
  to: '2026-01-11',
  weeks: ['2026-01-05'],
  total: 1,
  limit: 50,
  offset: 0,
  people: [{ id: 4, name: 'Dee Okafor', weekly_hours: 40, allocated: [45] }],
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let patchResponse: () => Promise<Response>
const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  if (url.startsWith('/api/capacity')) return Promise.resolve(json(200, capacity))
  if (url === '/api/people/4' && init?.method === 'PATCH') return patchResponse()
  return Promise.reject(new Error(`unexpected request ${url}`))
})

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function editTo48() {
  render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
  fireEvent.click(await screen.findByRole('button', { name: /per week for Dee Okafor/ }))
  fireEvent.change(screen.getByLabelText('Weekly hours for Dee Okafor'), { target: { value: '48' } })
}

function weekCell() {
  return within(screen.getByRole('row', { name: /Dee Okafor/ })).getByTitle(/week of/)
}

describe('editing weekly hours', () => {
  it('recolours the row from the saved value without refetching', async () => {
    patchResponse = () => Promise.resolve(json(200, { id: 4, name: 'Dee Okafor', weekly_hours: 48 }))
    await editTo48()
    expect(weekCell()).toHaveClass('cell-over')

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('button', { name: /48h per week for Dee Okafor/ })).toBeInTheDocument()
    expect(weekCell()).toHaveClass('cell-under')
    expect(weekCell()).toHaveTextContent('3h free')
    const capacityLoads = fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/capacity'))
    expect(capacityLoads).toHaveLength(1)
  })

  it('keeps the stored value and the typed one when the save fails', async () => {
    patchResponse = () => Promise.resolve(json(500, { error: 'could not save weekly hours' }))
    await editTo48()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Not saved. The server couldn't save it. Try again. Dee Okafor still has 40h.",
    )
    expect(screen.getByLabelText('Weekly hours for Dee Okafor')).toHaveValue(48)
    expect(weekCell()).toHaveClass('cell-over')
    expect(weekCell()).toHaveTextContent('5h over')
  })

  it('shows the API reason for a rejected value', async () => {
    patchResponse = () => Promise.resolve(json(400, { error: 'weekly_hours must be between 0 and 168' }))
    await editTo48()

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Weekly_hours must be between 0 and 168.')
  })
})
