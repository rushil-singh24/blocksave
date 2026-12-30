import { DRIVING } from './config'

export interface Point {
  lat: number
  lon: number
}

const EARTH_MILES = 3958.8
const rad = (deg: number) => (deg * Math.PI) / 180

export function milesBetween(a: Point, b: Point): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** One-way estimate from straight-line distance. */
export function estimateDriveMinutes(a: Point, b: Point): number {
  return ((milesBetween(a, b) * DRIVING.detourFactor) / DRIVING.milesPerHour) * 60
}

/** Expected minutes between stops when `stops` homes are spread evenly over an area. */
export function estimateHopMinutes(squareMiles: number, stops = 8): number {
  const miles = 0.7124 * Math.sqrt(squareMiles / stops) * DRIVING.detourFactor
  return DRIVING.minutesPerStop + (miles / DRIVING.milesPerHour) * 60
}

/** Average drive between homes on a block. A home in another neighborhood is at least as far as the drive between the two. */
export function blockHopMinutes(
  main: Point & { hopMinutes: number },
  extra: (Point & { hopMinutes: number })[],
): number {
  const hops = [main.hopMinutes, ...extra.map((a) => Math.max(a.hopMinutes, estimateDriveMinutes(main, a)))]
  return hops.reduce((total, h) => total + h, 0) / hops.length
}

type Ring = number[][]
export interface Shape {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: unknown[]
}

/** Ray casting over every ring, so holes work too. */
export function isInside(point: Point, shape: Shape): boolean {
  const rings = (shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat(1)) as Ring[]
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi = 0, yi = 0] = ring[i]!,
        [xj = 0, yj = 0] = ring[j]!
      if (yi > point.lat !== yj > point.lat && point.lon < ((xj - xi) * (point.lat - yi)) / (yj - yi) + xi)
        inside = !inside
    }
  }
  return inside
}

/** A closed ring of points `miles` from the center, as [lon, lat] pairs for a map. */
export function circle(center: Point, miles: number, steps = 96): [number, number][] {
  const d = miles / EARTH_MILES
  return Array.from({ length: steps + 1 }, (_, i) => {
    const bearing = (2 * Math.PI * (i % steps)) / steps
    const lat = Math.asin(
      Math.sin(rad(center.lat)) * Math.cos(d) + Math.cos(rad(center.lat)) * Math.sin(d) * Math.cos(bearing),
    )
    const lon =
      rad(center.lon) +
      Math.atan2(
        Math.sin(bearing) * Math.sin(d) * Math.cos(rad(center.lat)),
        Math.cos(d) - Math.sin(rad(center.lat)) * Math.sin(lat),
      )
    return [(lon * 180) / Math.PI, (lat * 180) / Math.PI]
  })
}
