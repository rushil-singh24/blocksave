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
