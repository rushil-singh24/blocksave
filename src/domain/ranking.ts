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
const sum = (
  areas: AreaResponse[],
  key: 'alerted' | 'engaged' | 'joined' | 'flyersHandedOut' | 'flyerScans',
) => areas.reduce((total, a) => total + a[key], 0)

export function platformRates(areas: AreaResponse[]): PlatformRates {
  const enough = sum(areas, 'alerted') >= RANKING.minAlertsForPlatformRate
  const handedOut = sum(areas, 'flyersHandedOut')
  return {
    engagement: enough ? ratio(sum(areas, 'engaged'), sum(areas, 'alerted')) : RANKING.priorEngagementRate,
    join:
      enough && sum(areas, 'engaged') > 0
        ? ratio(sum(areas, 'joined'), sum(areas, 'engaged'))
        : RANKING.priorJoinRate,
    scan: handedOut > 0 ? sum(areas, 'flyerScans') / handedOut : null,
  }
}

/** A rate pulled toward the platform average until an area has its own history. */
export function smoothedRate(hits: number, tries: number, average: number): number {
  return (hits + RANKING.priorWeight * average) / (tries + RANKING.priorWeight)
}

const pricingFor = (area: AreaResponse, costs: BusinessCosts): PricingInput => ({
  ...costs,
  roundTripMinutes: area.roundTripMinutes,
  hopMinutes: area.hopMinutes,
})

export interface Trip {
  roundTripMinutes: number
  hopMinutes: number
}

/** Crew minutes for a whole day: driving, the jobs, and the setup that later homes do not need again. */
const dayMinutes = (
  homes: number,
  trip: Trip,
  costs: Pick<BusinessCosts, 'minutesPerJob' | 'setupMinutesSaved'>,
) =>
  homes * costs.minutesPerJob +
  trip.roundTripMinutes +
  Math.max(0, homes - 1) * (trip.hopMinutes - (costs.setupMinutesSaved ?? 0))

/** What a day earns after crew time, when each home pays `priceEachCents`. */
export const earningsCents = (
  homes: number,
  priceEachCents: number,
  trip: Trip,
  costs: Pick<BusinessCosts, 'crewCostPerHourCents' | 'minutesPerJob' | 'setupMinutesSaved'>,
) => Math.round(homes * priceEachCents - (costs.crewCostPerHourCents / 60) * dayMinutes(homes, trip, costs))

/** The same at our suggested price. `homes` may be fractional, because it can be an expectation. */
export function dayProfitCents(homes: number, area: AreaResponse, costs: BusinessCosts): number {
  const pricing = pricingFor(area, costs)
  const level = Math.max(1, homes)
  const low = priceCents(Math.floor(level), pricing)
  // Blend between whole homes. Rounding would let 2.4 homes outrank 2.6 by keeping a higher price.
  const price = low + (priceCents(Math.ceil(level), pricing) - low) * (level % 1)
  return earningsCents(homes, price, area, costs)
}

function chooseAction(
  area: AreaResponse,
  expectedHomes: number,
  costs: BusinessCosts,
  rates: PlatformRates,
): Action {
  if (expectedHomes >= costs.minHomes)
    return dayProfitCents(expectedHomes, area, costs) >= 0 ? 'email' : 'wait'
  // Flyers can bring homes the email estimate cannot see, so judge paper on a day that just reaches the minimum.
  if (dayProfitCents(costs.minHomes, area, costs) < 0) return 'wait'
  if (area.eligible >= ACTION.someSignups) return 'both'
  const untested = area.flyersHandedOut === 0
  const scansWell = !untested && area.flyerScans / area.flyersHandedOut >= (rates.scan ?? 0)
  return area.roundTripMinutes / 2 <= ACTION.closeMinutes && (untested || scansWell) ? 'flyers' : 'wait'
}

function explain(area: AreaResponse, action: Action, costs: BusinessCosts, rates: PlatformRates): string {
  const away = `${Math.round(area.roundTripMinutes / 2)} minutes away`
  const people =
    area.signedUp < PRIVACY_FLOOR ? 'fewer than 5 people signed up' : `${area.signedUp} people signed up`
  const start = `${away}, ${people}`

  if (action === 'wait') {
    if (dayProfitCents(costs.minHomes, area, costs) < 0)
      return `${start}. The drive costs more than ${costs.minHomes} homes would earn.`
    if (area.flyersHandedOut > 0)
      return `${start}. Too few sign-ups to fill a day, and flyers there were scanned less than average.`
    return `${start}. Too few sign-ups to fill a day, and too far to try flyers first.`
  }
  if (area.signedUp < PRIVACY_FLOOR) {
    return area.flyersHandedOut === 0
      ? `${start}. Close enough to try flyers.`
      : `${start}, but flyers there are scanned more than average.`
  }
  if (area.alerted < MIN_ALERTS_TO_COMPARE) return `${start}. Not enough responses yet to compare.`

  const times = ratio(ratio(area.engaged, area.alerted), rates.engagement)
  if (times >= 1.75)
    return `${start}, and they respond ${times >= 2.5 ? `${Math.round(times)} times` : 'about twice'} as often as average.`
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
        ...area,
        engagementRate,
        joinRate,
        expectedHomes,
        action,
        expectedProfitCents: dayProfitCents(expectedHomes, area, costs),
        reason: explain(area, action, costs, rates),
      }
    })
    .sort((a, b) => b.expectedProfitCents - a.expectedProfitCents || a.label.localeCompare(b.label))
    .map((area, i) => ({ ...area, rank: i + 1 }))
}

const percent = (rate: number) => `${Math.round(rate * 100)}%`
const isHidden = (count: number) => count > 0 && count < PRIVACY_FLOOR

/**
 * The working behind one place in the list, in plain words and with its real numbers.
 * Homes expected and earnings would let someone work back to a small count, so they go when it goes.
 * Rates come from every company's blocks, so they are shown without the counts behind them.
 */
export function rankingSteps(
  area: RankedArea,
  costs: Pick<BusinessCosts, 'homesPerDay'>,
): [label: string, text: string][] {
  const { signedUp, eligible, alerted, engaged, engagementRate, joinRate, expectedHomes } = area
  const drive: [string, string] = [
    'Drive',
    `${Math.round(area.roundTripMinutes / 2)} minutes each way. You pay for it once, however many homes you serve.`,
  ]
  if (signedUp < PRIVACY_FLOOR) {
    return [
      ['Who can be emailed', 'Fewer than 5 people signed up, so we do not show counts or rates.'],
      [
        'How often they respond',
        'There is little to go on, so this neighborhood starts near the average of all of them.',
      ],
      drive,
    ]
  }

  const canCount = !isHidden(eligible),
    canRate = !isHidden(alerted)
  const steps: [string, string][] = [
    [
      'Who can be emailed',
      eligible === signedUp
        ? `All ${signedUp} people signed up.`
        : `${canCount ? eligible : 'Fewer than 5'} of the ${signedUp} people signed up. The others want another service, were emailed a lot lately, or are booked that week.`,
    ],
    [
      'How often they respond',
      !canRate
        ? 'Few alerts sent so far, so it starts near the average.'
        : alerted === 0
          ? `No alerts sent yet, so it starts at the average, ${percent(engagementRate)}.`
          : `${percent(engagementRate)} of alerts. A short history is pulled toward the average.`,
    ],
    [
      'How often those join',
      !canRate
        ? 'Too few to say, so it starts near the average.'
        : engaged === 0
          ? `No responses yet, so it starts at the average, ${percent(joinRate)}.`
          : `${percent(joinRate)} of people who respond, worked out the same way.`,
    ],
  ]
  if (canCount && canRate) {
    const isCapped = expectedHomes >= costs.homesPerDay
    steps.push(
      [
        'Homes expected',
        isCapped
          ? `${costs.homesPerDay}, the most you serve in a day.`
          : `${eligible} people x ${percent(engagementRate)} x ${percent(joinRate)} = about ${expectedHomes.toFixed(1)}.`,
      ],
      [
        'What the day earns',
        `${area.expectedProfitCents < 0 ? 'A loss of about' : 'About'} $${Math.abs(Math.round(area.expectedProfitCents / 100))} after paying the crew. This is what we rank by.`,
      ],
    )
  } else steps.push(['Homes expected', 'Hidden, because it would reveal a count under 5.'])
  return [...steps, drive]
}
