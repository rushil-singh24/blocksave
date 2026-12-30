import { isInside, type Point, type Shape } from '@/domain/geo'

/** The same numbers on every run, so the demo is repeatable. */
export function randomFrom(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647
}

export function pointInside(shape: Shape, random: () => number): Point {
  const flat = JSON.stringify(shape.coordinates)
    .match(/-?\d+\.?\d*/g)!
    .map(Number)
  const lons = flat.filter((_, i) => i % 2 === 0),
    lats = flat.filter((_, i) => i % 2 === 1)
  const [west, east, south, north] = [
    Math.min(...lons),
    Math.max(...lons),
    Math.min(...lats),
    Math.max(...lats),
  ]
  for (;;) {
    const p = { lat: south + random() * (north - south), lon: west + random() * (east - west) }
    if (isInside(p, shape)) return { lat: Number(p.lat.toFixed(5)), lon: Number(p.lon.toFixed(5)) }
  }
}
