import { z } from 'zod'
import { estimateHopMinutes, type Point } from '@/domain/geo'

const TIGERWEB = 'https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/Tracts_Blocks/MapServer/1/query'
const GEOCODER = 'https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress'
const SQUARE_METERS_PER_MILE = 2_589_988

const blockGroups = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.array(z.any()) }),
      properties: z.object({
        GEOID: z.string(), HU100: z.coerce.number(), CENTLAT: z.coerce.number(), CENTLON: z.coerce.number(), AREALAND: z.coerce.number(),
      }),
    }),
  ),
})

const matches = z.object({
  result: z.object({
    addressMatches: z.array(
      z.object({
        matchedAddress: z.string(),
        coordinates: z.object({ x: z.number(), y: z.number() }),
        geographies: z.record(z.string(), z.array(z.object({ GEOID: z.string() }).loose())),
      }),
    ),
  }),
})

export type Boundary = z.output<typeof blockGroups>['features'][number]['geometry']

export interface CensusArea extends Point {
  id: string
  homes: number
  hopMinutes: number
  boundary: Boundary
}

async function getJson(url: string, params: Record<string, string>): Promise<unknown> {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`Census service answered ${response.status}`)
  return response.json()
}

/** Asks only for home counts, location and shape. Population and demographic fields are never requested. */
export async function fetchAreas(geoids: string[]): Promise<CensusArea[]> {
  if (!geoids.every((g) => /^\d{12}$/.test(g))) throw new Error('A block group id has 12 digits')
  const data = blockGroups.parse(
    await getJson(TIGERWEB, {
      where: `GEOID IN (${geoids.map((g) => `'${g}'`).join(',')})`,
      outFields: 'GEOID,HU100,CENTLAT,CENTLON,AREALAND',
      outSR: '4326', geometryPrecision: '5', f: 'geojson',
    }),
  )
  return data.features.map(({ geometry, properties: p }) => ({
    id: p.GEOID, homes: p.HU100, lat: p.CENTLAT, lon: p.CENTLON, boundary: geometry,
    hopMinutes: Math.round(estimateHopMinutes(p.AREALAND / SQUARE_METERS_PER_MILE) * 10) / 10,
  }))
}

export interface GeocodedAddress extends Point {
  matchedAddress: string
  areaId: string
}

/** Null when the Census has no match. Throws when the service cannot be reached. */
export async function geocode(address: string): Promise<GeocodedAddress | null> {
  const data = matches.parse(
    await getJson(GEOCODER, {
      address, benchmark: 'Public_AR_Current', vintage: 'Census2020_Current', layers: 'Census Blocks', format: 'json',
    }),
  )
  const match = data.result.addressMatches[0]
  const block = match && Object.values(match.geographies)[0]?.[0]
  if (!match || !block) return null
  // The first 12 digits of a block id are its block group.
  return { matchedAddress: match.matchedAddress, lat: match.coordinates.y, lon: match.coordinates.x, areaId: block.GEOID.slice(0, 12) }
}
