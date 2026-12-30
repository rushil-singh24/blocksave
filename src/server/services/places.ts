import { eq } from 'drizzle-orm'
import type { Point } from '@/domain/geo'
import { fetchAreas, geocode } from '@/integrations/census/client'
import type { DriveTime, RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import { area, driveTimeCache, geocodeCache } from '../db/schema'

export interface Place extends Point {
  matchedAddress: string
  areaId: string
}

export const normalizeAddress = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()

/** The geocoder drops unit numbers, so put back the one that was typed. The crew needs it. */
export function homeAddress(matchedAddress: string, typed: string): string {
  const unit = /(?:\b(?:apt|apartment|unit|suite|ste)\b\.?\s*#?\s*|#\s*)([a-z0-9-]+)/i.exec(typed)?.[1]
  return unit ? `${matchedAddress}, Unit ${unit.toUpperCase()}` : matchedAddress
}

/** Null when the address is unknown. Throws when the geocoder cannot be reached and nothing is cached. */
export async function locate(db: Db, address: string): Promise<Place | null> {
  const query = normalizeAddress(address)
  const cached = db.select().from(geocodeCache).where(eq(geocodeCache.query, query)).get()
  if (cached) return cached

  const found = await geocode(address)
  if (!found) return null
  if (!db.select({ id: area.id }).from(area).where(eq(area.id, found.areaId)).get()) {
    const [fetched] = await fetchAreas([found.areaId])
    if (!fetched) return null
    const zip = /\b\d{5}\b(?!.*\b\d{5}\b)/.exec(found.matchedAddress)?.[0]
    const street = (found.matchedAddress.split(',')[0] ?? '')
      .replace(/^\S+\s+/, '')
      .toLowerCase()
      .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    db.insert(area)
      .values({ ...fetched, label: `Near ${street}${zip ? `, ${zip}` : ''}` })
      .onConflictDoNothing()
      .run()
  }
  db.insert(geocodeCache)
    .values({ query, ...found })
    .onConflictDoNothing()
    .run()
  return found
}

export async function roundTrip(
  db: Db,
  provider: RoutingProvider,
  from: Point,
  to: Point,
): Promise<DriveTime> {
  const at = (p: Point) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`
  const key = `${provider.name}:${at(from)}:${at(to)}`
  const cached = db.select().from(driveTimeCache).where(eq(driveTimeCache.key, key)).get()
  if (cached) return { minutes: cached.minutes * 2, isEstimate: cached.isEstimate }
  const oneWay = await provider.driveTime(from, to)
  // A fallback estimate is not cached under the real provider's name, so the next request tries again.
  if (oneWay.isEstimate === (provider.name === 'estimate')) {
    db.insert(driveTimeCache)
      .values({ key, ...oneWay })
      .onConflictDoNothing()
      .run()
  }
  return { minutes: oneWay.minutes * 2, isEstimate: oneWay.isEstimate }
}
