import { z } from 'zod'
import { estimateHopMinutes, isInside, milesBetween, type Point, type Shape } from '@/domain/geo'

const TIGER = 'https://tigerweb.geo.census.gov/arcgis/rest/services'
const TIGERWEB = `${TIGER}/Census2020/Tracts_Blocks/MapServer/1/query`
const ZIP_AREAS = `${TIGER}/Census2020/PUMA_TAD_TAZ_UGA_ZCTA/MapServer/2/query`
const LOCAL_ROADS = `${TIGER}/TIGERweb/Transportation/MapServer/8/query`
const GEOCODER = 'https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress'
const SQUARE_METERS_PER_MILE = 2_589_988

const blockGroups = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.array(z.any()) }),
      properties: z.object({
        GEOID: z.string(),
        HU100: z.coerce.number(),
        CENTLAT: z.coerce.number(),
        CENTLON: z.coerce.number(),
        AREALAND: z.coerce.number(),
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

async function getJson(
  url: string,
  params: Record<string, string>,
  signal = AbortSignal.timeout(12_000),
): Promise<unknown> {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, { signal })
  if (!response.ok) throw new Error(`Census service answered ${response.status}`)
  return response.json()
}

/** Asks only for home counts, location and shape. Population and demographic fields are never requested. */
export async function fetchAreas(geoids: string[], signal?: AbortSignal): Promise<CensusArea[]> {
  if (!geoids.every((g) => /^\d{12}$/.test(g))) throw new Error('A block group id has 12 digits')
  const data = blockGroups.parse(
    await getJson(
      TIGERWEB,
      {
        where: `GEOID IN (${geoids.map((g) => `'${g}'`).join(',')})`,
        outFields: 'GEOID,HU100,CENTLAT,CENTLON,AREALAND',
        outSR: '4326',
        geometryPrecision: '5',
        f: 'geojson',
      },
      signal,
    ),
  )
  return data.features.map(({ geometry, properties: p }) => ({
    id: p.GEOID,
    homes: p.HU100,
    lat: p.CENTLAT,
    lon: p.CENTLON,
    boundary: geometry,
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
      address,
      benchmark: 'Public_AR_Current',
      vintage: 'Census2020_Current',
      layers: 'Census Blocks',
      format: 'json',
    }),
  )
  const match = data.result.addressMatches[0]
  const block = match && Object.values(match.geographies)[0]?.[0]
  if (!match || !block) return null
  // The first 12 digits of a block id are its block group.
  return {
    matchedAddress: match.matchedAddress,
    lat: match.coordinates.y,
    lon: match.coordinates.x,
    areaId: block.GEOID.slice(0, 12),
  }
}

const centers = z.object({
  features: z.array(
    z.object({
      properties: z.object({ GEOID: z.string(), CENTLAT: z.coerce.number(), CENTLON: z.coerce.number() }),
    }),
  ),
})
const roads = z.object({
  features: z.array(
    z.object({
      geometry: z
        .object({ type: z.enum(['LineString', 'MultiLineString']), coordinates: z.array(z.any()) })
        .nullable(),
      properties: z.object({ NAME: z.string() }),
    }),
  ),
})

export type Road = { name: string; points: Point[] }

/** The street that passes closest to the middle of each area, never the same one twice. */
export function nameAreas(areas: CensusArea[], streets: Road[]): Map<string, string> {
  const names = new Map<string, string>()
  const used = new Set<string>()
  for (const a of areas) {
    const nearest = streets
      .filter((r) => !used.has(r.name) && r.points.some((p) => isInside(p, a.boundary as Shape)))
      .map((r) => ({ name: r.name, miles: Math.min(...r.points.map((p) => milesBetween(a, p))) }))
      .sort((x, y) => x.miles - y.miles)[0]
    if (!nearest) continue
    used.add(nearest.name)
    names.set(a.id, nearest.name)
  }
  return names
}

async function fetchLocalRoads(areas: CensusArea[], signal: AbortSignal): Promise<Road[]> {
  const corners = areas.flatMap(
    (a) =>
      (a.boundary.type === 'Polygon' ? a.boundary.coordinates.flat(1) : a.boundary.coordinates.flat(2)) as [
        number,
        number,
      ][],
  )
  const lons = corners.map((c) => c[0]),
    lats = corners.map((c) => c[1])
  const data = roads.parse(
    await getJson(
      LOCAL_ROADS,
      {
        geometry: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)].join(','),
        geometryType: 'esriGeometryEnvelope',
        inSR: '4326',
        where: "MTFCC='S1400' AND NAME IS NOT NULL",
        outFields: 'NAME',
        outSR: '4326',
        geometryPrecision: '5',
        resultRecordCount: '3000',
        f: 'geojson',
      },
      signal,
    ),
  )
  return data.features.flatMap(({ geometry, properties }) =>
    geometry
      ? [
          {
            name: properties.NAME,
            points: (
              (geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat(1)) as [
                number,
                number,
              ][]
            ).map(([lon, lat]) => ({ lat, lon })),
          },
        ]
      : [],
  )
}

export interface AreaSearch {
  shop: Point
  radiusMiles: number
  zip: string
  limit: number
}

/**
 * The neighborhoods closest to the middle of a ZIP that the shop can also reach, each named after a street in it.
 * All requests share one time limit, because someone is waiting for the page.
 */
export async function findAreasNear({
  shop,
  radiusMiles,
  zip,
  limit,
}: AreaSearch): Promise<(CensusArea & { label: string })[]> {
  if (!/^\d{5}$/.test(zip)) throw new Error('A ZIP has 5 digits')
  const signal = AbortSignal.timeout(15_000)
  const middle = centers.parse(
    await getJson(
      ZIP_AREAS,
      { where: `GEOID='${zip}'`, outFields: 'GEOID,CENTLAT,CENTLON', returnGeometry: 'false', f: 'geojson' },
      signal,
    ),
  ).features[0]?.properties
  if (!middle) return []
  const from = { lat: middle.CENTLAT, lon: middle.CENTLON }
  const nearby = centers
    .parse(
      await getJson(
        TIGERWEB,
        {
          geometry: `${from.lon},${from.lat}`,
          geometryType: 'esriGeometryPoint',
          inSR: '4326',
          distance: '3',
          units: 'esriSRUnit_StatuteMile',
          where: 'HU100>=100',
          outFields: 'GEOID,CENTLAT,CENTLON',
          returnGeometry: 'false',
          f: 'geojson',
        },
        signal,
      ),
    )
    .features.map(({ properties: p }) => ({ id: p.GEOID, lat: p.CENTLAT, lon: p.CENTLON }))
    .filter((a) => milesBetween(shop, a) <= radiusMiles)
    .sort((a, b) => milesBetween(from, a) - milesBetween(from, b))
    .slice(0, limit)
  if (!nearby.length) return []
  const areas = await fetchAreas(
    nearby.map((a) => a.id),
    signal,
  )
  // A missing street name is not worth losing the neighborhoods over.
  const names = nameAreas(areas, await fetchLocalRoads(areas, signal).catch(() => []))
  return areas.map((a, i) => ({ ...a, label: `${names.get(a.id) ?? `Neighborhood ${i + 1}`}, near ${zip}` }))
}
