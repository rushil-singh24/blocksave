import { ACTION, MIN_ALERTS_TO_COMPARE, PRIVACY_FLOOR, RANKING } from './config'
import { priceCents, type PricingInput } from './pricing'

export interface AreaResponse {
  areaId: string
  label: string
  roundTripMinutes: number
  hopMinutes: number
  signedUp: number
  /** Opted in, wants this service, not fatigued, not already booked that week. */
  eligible: number
  /** Distinct homeowners alerted, engaged and joined. */
  alerted: number
  engaged: number
  joined: number
  flyersHandedOut: number
  flyerScans: number
}

export interface BusinessCosts {
  basePriceCents: number
  lowestPriceCents: number
  crewCostPerHourCents: number
  minutesPerJob: number
  setupMinutesSaved?: number
  homesPerDay: number
  customerShare: number
  minHomes: number
}

export type Action = 'email' | 'flyers' | 'both' | 'wait'

export interface RankedArea extends AreaResponse {
  rank: number
  engagementRate: number
  joinRate: number
  expectedHomes: number
  expectedProfitCents: number
  action: Action
  reason: string
}

export interface PlatformRates {
  engagement: number
  join: number
  scan: number | null
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0)
const sum = (areas: AreaResponse[], key: 'alerted' | 'engaged' | 'joined' | 'flyersHandedOut' | 'flyerScans') =>
  areas.reduce((total, a) => total + a[key], 0)

export function platformRates(areas: AreaResponse[]): PlatformRates {
  const enough = sum(areas, 'alerted') >= RANKING.minAlertsForPlatformRate
  const handedOut = sum(areas, 'flyersHandedOut')
  return {
    engagement: enough ? ratio(sum(areas, 'engaged'), sum(areas, 'alerted')) : RANKING.priorEngagementRate,
    join: enough && sum(areas, 'engaged') > 0 ? ratio(sum(areas, 'joined'), sum(areas, 'engaged')) : RANKING.priorJoinRate,
    scan: handedOut > 0 ? sum(areas, 'flyerScans') / handedOut : null,
  }
}

/** A rate pulled toward the platform average until an area has its own history. */
export function smoothedRate(hits: number, tries: number, average: number): number {
  return (hits + RANKING.priorWeight * average) / (tries + RANKING.priorWeight)
}

const pricingFor = (area: AreaResponse, costs: BusinessCosts): PricingInput => ({ ...costs, roundTripMinutes: area.roundTripMinutes, hopMinutes: area.hopMinutes })

/** What a day earns after crew time. `homes` may be fractional, because it can be an expectation. */
export function dayProfitCents(homes: number, area: AreaResponse, costs: BusinessCosts): number {
  const perMinute = costs.crewCostPerHourCents / 60
  const pricing = pricingFor(area, costs)
  const level = Math.max(1, homes)
  const low = priceCents(Math.floor(level), pricing)
  // Blend between whole homes. Rounding would let 2.4 homes outrank 2.6 by keeping a higher price.
  const price = low + (priceCents(Math.ceil(level), pricing) - low) * (level % 1)
  const routeMinutes = area.roundTripMinutes + Math.max(0, homes - 1) * (area.hopMinutes - (costs.setupMinutesSaved ?? 0))
  return Math.round(homes * (price - perMinute * costs.minutesPerJob) - perMinute * routeMinutes)
}

function chooseAction(area: AreaResponse, expectedHomes: number, costs: BusinessCosts, rates: PlatformRates): Action {
  if (expectedHomes >= costs.minHomes) return dayProfitCents(expectedHomes, area, costs) >= 0 ? 'email' : 'wait'
  // Flyers can bring homes the email estimate cannot see, so judge paper on a day that just reaches the minimum.
  if (dayProfitCents(costs.minHomes, area, costs) < 0) return 'wait'
  if (area.eligible >= ACTION.someSignups) return 'both'
  const untested = area.flyersHandedOut === 0
  const scansWell = !untested && area.flyerScans / area.flyersHandedOut >= (rates.scan ?? 0)
  return area.roundTripMinutes / 2 <= ACTION.closeMinutes && (untested || scansWell) ? 'flyers' : 'wait'
}

function explain(area: AreaResponse, action: Action, costs: BusinessCosts, rates: PlatformRates): string {
  const away = `${Math.round(area.roundTripMinutes / 2)} minutes away`
  const people = area.signedUp < PRIVACY_FLOOR ? 'fewer than 5 people signed up' : `${area.signedUp} people signed up`
  const start = `${away}, ${people}`

  if (action === 'wait') {
    if (dayProfitCents(costs.minHomes, area, costs) < 0) return `${start}. The drive costs more than ${costs.minHomes} homes would earn.`
    if (area.flyersHandedOut > 0) return `${start}. Too few sign-ups to fill a day, and flyers there were scanned less than average.`
    return `${start}. Too few sign-ups to fill a day, and too far to try flyers first.`
  }
  if (area.signedUp < PRIVACY_FLOOR) {
    return area.flyersHandedOut === 0 ? `${start}. Close enough to try flyers.` : `${start}, but flyers there are scanned more than average.`
  }
  if (area.alerted < MIN_ALERTS_TO_COMPARE) return `${start}. Not enough responses yet to compare.`

  const times = ratio(ratio(area.engaged, area.alerted), rates.engagement)
  if (times >= 1.75) return `${start}, and they respond ${times >= 2.5 ? `${Math.round(times)} times` : 'about twice'} as often as average.`
  if (times >= 1.15) return `${start}, and they respond more often than average.`
  if (times > 0.85) return `${start}, and they respond about as often as average.`
  return `${start}, but they respond less often than average.`
}

/** Best expected day first. */
export function rankAreas(areas: AreaResponse[], costs: BusinessCosts): RankedArea[] {
  const rates = platformRates(areas)
  return areas
    .map((area) => {
      const engagementRate = smoothedRate(area.engaged, area.alerted, rates.engagement)
      const joinRate = smoothedRate(area.joined, area.engaged, rates.join)
      const expectedHomes = Math.min(costs.homesPerDay, area.eligible * engagementRate * joinRate)
      const action = chooseAction(area, expectedHomes, costs, rates)
      return {
        ...area, engagementRate, joinRate, expectedHomes, action,
        expectedProfitCents: dayProfitCents(expectedHomes, area, costs),
        reason: explain(area, action, costs, rates),
      }
    })
    .sort((a, b) => b.expectedProfitCents - a.expectedProfitCents || a.label.localeCompare(b.label))
    .map((area, i) => ({ ...area, rank: i + 1 }))
}
