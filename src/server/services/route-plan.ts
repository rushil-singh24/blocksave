import { DRIVING } from '@/domain/config'
import { showTime } from '@/domain/dates'
import { estimateDriveMinutes, type Point } from '@/domain/geo'
import { arrivalTimes, planRoute, routeMinutes } from '@/domain/route'
import type { dealJoin } from '../db/schema'
import type { Deal } from './deals'
import type { Business } from './insights'

type Join = typeof dealJoin.$inferSelect

export interface RoutePlan {
  stops: (Join & { arrives: string; directionsUrl: string })[]
  leaveShop: string
  lastJobEnds: string
  backAtShop: string
  /** The round trip, with parking and unloading between homes. */
  driveMinutes: number
  jobMinutes: number
  /** The last job is expected to end after the arrival window does. */
  runsLate: boolean
}

const minuteOf = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return h * 60 + m
}

/** A time of day from minutes after midnight. Works past midnight and before it. */
function clock(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440
  return showTime(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
}

export function showMinutes(minutes: number): string {
  const total = Math.round(minutes)
  const [h, m] = [Math.floor(total / 60), total % 60]
  return [h > 0 && `${h} hr`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ')
}

/** Coordinates, so the link matches the pin and also works for simulated homes. */
const directionsTo = (p: Point) =>
  `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${p.lat},${p.lon}`

/** Minutes for the last of `homes` jobs. Setting up is quicker after the first. */
const jobAfterFirst = (shop: Business, homes: number) =>
  homes > 1 ? Math.max(0, shop.minutesPerJob - shop.setupMinutesSaved) : shop.minutesPerJob

/** The crew reaches the first home when the arrival window opens. Null when there is nobody to visit. */
export function planBlock(
  shop: Business,
  deal: Pick<Deal, 'windowStart' | 'windowEnd'>,
  joins: Join[],
): RoutePlan | null {
  const base = { lat: shop.baseLat, lon: shop.baseLon }
  const order = planRoute(base, joins)
  const [first, last] = [order[0], order.at(-1)]
  if (!first || !last) return null
  const start = minuteOf(deal.windowStart)
  const arrivals = arrivalTimes(
    order,
    start,
    shop.minutesPerJob,
    DRIVING.minutesPerStop,
    shop.setupMinutesSaved,
  )
  const end = arrivals.at(-1)! + jobAfterFirst(shop, order.length)
  return {
    stops: order.map((j, i) => ({ ...j, arrives: clock(arrivals[i]!), directionsUrl: directionsTo(j) })),
    leaveShop: clock(start - estimateDriveMinutes(base, first)),
    lastJobEnds: clock(end),
    backAtShop: clock(end + estimateDriveMinutes(last, base)),
    driveMinutes: routeMinutes(base, order) + (order.length - 1) * DRIVING.minutesPerStop,
    jobMinutes: shop.minutesPerJob + (order.length - 1) * jobAfterFirst(shop, 2),
    runsLate: end > minuteOf(deal.windowEnd),
  }
}
