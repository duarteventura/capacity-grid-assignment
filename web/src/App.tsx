import { useEffect, useState } from 'react'
import { CapacityGrid } from './CapacityGrid'
import { RangeControls } from './RangeControls'
import { rangeFromURL, type Range } from './range'

// Opens on this week and the five after it, unless the URL names a range
// (?from=YYYY-MM-DD&to=YYYY-MM-DD), so any view can be bookmarked or shared.
export function App() {
  const [range, setRange] = useState<Range>(() => rangeFromURL(window.location.search))

  useEffect(() => {
    const url = new URL(window.location.href)
    url.searchParams.set('from', range.from)
    url.searchParams.set('to', range.to)
    window.history.replaceState(null, '', url)
  }, [range])

  return (
    <main>
      <h1>Team capacity</h1>
      <RangeControls range={range} onChange={setRange} />
      <CapacityGrid from={range.from} to={range.to} />
    </main>
  )
}
