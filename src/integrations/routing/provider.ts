import { z } from 'zod'
import { estimateDriveMinutes, type Point } from '@/domain/geo'

export interface DriveTime {
  minutes: number
  isEstimate: boolean
}

export interface RoutingProvider {
  readonly name: string
  driveTime(from: Point, to: Point): Promise<DriveTime>
}

export const estimateProvider: RoutingProvider = {
  name: 'estimate',
  driveTime: async (from, to) => ({ minutes: estimateDriveMinutes(from, to), isEstimate: true }),
}

const directions = z.object({
  features: z
    .array(z.object({ properties: z.object({ summary: z.object({ duration: z.number() }) }) }))
    .min(1),
})

/** Falls back to the estimate, which stays labeled as one, if the service fails. */
export function openRouteServiceProvider(apiKey: string): RoutingProvider {
  return {
    name: 'openrouteservice',
    async driveTime(from, to) {
      try {
        const query = new URLSearchParams({ start: `${from.lon},${from.lat}`, end: `${to.lon},${to.lat}` })
        const response = await fetch(`https://api.openrouteservice.org/v2/directions/driving-car?${query}`, {
          headers: { Authorization: apiKey },
          signal: AbortSignal.timeout(8_000),
        })
        if (!response.ok) throw new Error(`status ${response.status}`)
        const seconds = directions.parse(await response.json()).features[0]!.properties.summary.duration
        return { minutes: seconds / 60, isEstimate: false }
      } catch {
        return estimateProvider.driveTime(from, to)
      }
    },
  }
}

export const routingProvider = (apiKey?: string) =>
  apiKey ? openRouteServiceProvider(apiKey) : estimateProvider
