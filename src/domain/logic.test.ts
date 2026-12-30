import { describe, expect, it } from 'vitest'
import { assertMove, canMove, stateAtCutoff, type DealState } from './deal-state'
import {
  addDays,
  addMonths,
  isDay,
  monthDays,
  planningWeeks,
  suggestedCutoff,
  weekOf,
  workDay,
} from './dates'
import { circle, estimateDriveMinutes, milesBetween, type Point } from './geo'
import { dayProfitCents, rankAreas, smoothedRate, type AreaResponse, type BusinessCosts } from './ranking'
import { arrivalTimes, planRoute, routeMinutes } from './route'

const costs: BusinessCosts = {
  basePriceCents: 18900,
  lowestPriceCents: 11900,
  crewCostPerHourCents: 13000,
  minutesPerJob: 40,
  homesPerDay: 8,
  customerShare: 0.7,
  minHomes: 3,
}
const area = (areaId: string, over: Partial<AreaResponse> = {}): AreaResponse => ({
  areaId,
  label: areaId,
  roundTripMinutes: 50,
  hopMinutes: 3,
  signedUp: 12,
  eligible: 12,
  alerted: 20,
  engaged: 4,
  joined: 1,
  flyersHandedOut: 0,
  flyerScans: 0,
  ...over,
})
const byId = (areas: AreaResponse[]) => Object.fromEntries(rankAreas(areas, costs).map((a) => [a.areaId, a]))

describe('ranking', () => {
  it('does not let one lucky click beat a proven area', () => {
    const ranked = rankAreas(
      [
        area('lucky', { alerted: 1, engaged: 1, joined: 0 }),
        area('proven', { alerted: 30, engaged: 20, joined: 14 }),
      ],
      costs,
    )
    expect(ranked[0]!.areaId).toBe('proven')
    expect(smoothedRate(1, 1, 0.2)).toBeCloseTo(2 / 6)
  })
  it('ranks an area higher after more people respond, all else equal', () => {
    const before = rankAreas(
      [area('a', { engaged: 6, joined: 3 }), area('b', { engaged: 5, joined: 2 })],
      costs,
    )
    const after = rankAreas(
      [area('a', { engaged: 6, joined: 3 }), area('b', { engaged: 14, joined: 9 })],
      costs,
    )
    expect([before[0]!.areaId, after[0]!.areaId]).toEqual(['a', 'b'])
  })
  it('earns smoothly as expected homes grow, with no jumps from rounding', () => {
    const at = (homes: number) => dayProfitCents(homes, area('x'), costs)
    for (let homes = 0.5; homes < 8; homes += 0.05)
      expect(Math.abs(at(homes + 0.05) - at(homes))).toBeLessThan(700)
  })
  it('never expects more homes than a crew can serve or than can be alerted', () => {
    expect(byId([area('big', { eligible: 500, engaged: 20, joined: 20 })]).big!.expectedHomes).toBe(8)
    expect(byId([area('none', { eligible: 0 })]).none!.expectedHomes).toBe(0)
  })
  it('recommends each action for the right reason', () => {
    const ranked = byId([
      area('email', { eligible: 14, signedUp: 14, alerted: 30, engaged: 24, joined: 18 }),
      area('both', { eligible: 6, signedUp: 6 }),
      area('flyers', { eligible: 2, signedUp: 2, roundTripMinutes: 14, alerted: 0, engaged: 0, joined: 0 }),
      area('wait', { eligible: 6, signedUp: 6, roundTripMinutes: 110 }),
      area('badpaper', {
        eligible: 2,
        signedUp: 2,
        roundTripMinutes: 14,
        flyersHandedOut: 200,
        flyerScans: 0,
      }),
      area('goodpaper', {
        eligible: 2,
        signedUp: 2,
        roundTripMinutes: 14,
        flyersHandedOut: 100,
        flyerScans: 9,
      }),
    ])
    expect(Object.fromEntries(Object.entries(ranked).map(([k, v]) => [k, v.action]))).toEqual({
      email: 'email',
      both: 'both',
      flyers: 'flyers',
      wait: 'wait',
      badpaper: 'wait',
      goodpaper: 'flyers',
    })
    expect(ranked.wait!.reason).toContain('The drive costs more')
    expect(ranked.badpaper!.reason).toContain('scanned less than average')
  })
  it('hides small counts and admits low data', () => {
    const ranked = byId([
      area('tiny', { signedUp: 3, eligible: 3, roundTripMinutes: 10 }),
      area('new', { alerted: 4, engaged: 3 }),
    ])
    expect(ranked.tiny!.reason).toContain('fewer than 5')
    expect(ranked.tiny!.reason).not.toMatch(/\b3 people/)
    expect(ranked.new!.reason).toContain('Not enough responses yet')
  })
  it('gives finite numbers with no history at all', () => {
    const [only] = rankAreas(
      [area('x', { signedUp: 0, eligible: 0, alerted: 0, engaged: 0, joined: 0 })],
      costs,
    )
    expect(Number.isFinite(only!.expectedProfitCents)).toBe(true)
  })
})

describe('route', () => {
  const base = { lat: 0, lon: 0 }
  const flat = (a: Point, b: Point) => Math.hypot(a.lat - b.lat, a.lon - b.lon)
  const permutations = <T>(xs: T[]): T[][] =>
    xs.length < 2
      ? [xs]
      : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]))

  it('keeps every stop once and stays within 10% of the best route', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let trial = 0; trial < 15; trial++) {
      const stops = Array.from({ length: 6 }, (_, i) => ({
        id: String(i),
        lat: random() * 10,
        lon: random() * 10,
      }))
      const planned = planRoute(base, stops, flat)
      expect(new Set(planned.map((s) => s.id)).size).toBe(6)
      const best = Math.min(...permutations(stops).map((p) => routeMinutes(base, p, flat)))
      expect(routeMinutes(base, planned, flat)).toBeLessThanOrEqual(best * 1.1)
    }
  })
  it('handles zero and one stop', () => {
    expect(planRoute(base, [])).toEqual([])
    expect(planRoute(base, [{ lat: 1, lon: 1 }])).toHaveLength(1)
  })
  it('adds work, stop and drive time to each arrival', () => {
    expect(
      arrivalTimes(
        [
          { lat: 0, lon: 0 },
          { lat: 0, lon: 5 },
        ],
        540,
        40,
        2,
        0,
        flat,
      ),
    ).toEqual([540, 587])
    // Setting up is quicker from the second job on, so only the third arrival moves.
    expect(
      arrivalTimes(
        [
          { lat: 0, lon: 0 },
          { lat: 0, lon: 5 },
          { lat: 0, lon: 10 },
        ],
        540,
        40,
        2,
        10,
        flat,
      ),
    ).toEqual([540, 587, 624])
  })
})

describe('geo', () => {
  it('measures distance and estimates driving', () => {
    const a = { lat: 40, lon: -80 },
      b = { lat: 41, lon: -80 }
    expect(milesBetween(a, b)).toBeCloseTo(69.1, 0)
    expect(estimateDriveMinutes(a, b)).toBeCloseTo((69.1 * 1.3 * 60) / 22, 0)
  })
})

describe('planning', () => {
  it('draws the travel radius at the right distance', () => {
    const shop = { lat: 40.43, lon: -80.07 }
    for (const [lon, lat] of circle(shop, 9)) expect(milesBetween(shop, { lat, lon })).toBeCloseTo(9, 3)
  })
  it('offers eight Mondays in a row, each with enough notice, from any day', () => {
    for (let i = 0; i < 21; i++) {
      const today = addDays('2026-12-20', i)
      const weeks = planningWeeks(today, 8, 6)
      expect(weeks).toHaveLength(8)
      weeks.forEach((w, n) => expect([weekOf(w).start, w]).toEqual([w, addDays(weeks[0]!, n * 7)]))
      expect(workDay(weeks[0]!) >= addDays(today, 6)).toBe(true)
      expect(workDay(weeks[0]!) < addDays(today, 13)).toBe(true)
    }
  })
})

describe('calendar', () => {
  it('lines each month up under Sunday to Saturday', () => {
    const january = monthDays('2027-01')
    expect([january.indexOf('2027-01-01'), january.length, january.at(-1)]).toEqual([5, 36, '2027-01-31'])
    expect(monthDays('2028-02').at(-1)).toBe('2028-02-29')
    expect([addMonths('2026-12', 1), addMonths('2027-01', -1)]).toEqual(['2027-01', '2026-12'])
  })
  it('refuses dates that do not exist', () => {
    expect(['2027-01-31', '2027-02-30', '2027-13-01', '2027-01-00', 'soon', undefined].map(isDay)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ])
  })
  it('closes joining two days before, but leaves at least until tomorrow', () => {
    expect([
      suggestedCutoff('2027-01-07', '2026-12-27'),
      suggestedCutoff('2026-12-29', '2026-12-27'),
    ]).toEqual(['2027-01-05', '2026-12-28'])
  })
})

describe('deal states', () => {
  it('allows only the moves in the brief', () => {
    const states: DealState[] = ['draft', 'open', 'confirmed', 'completed', 'not_filled', 'cancelled']
    const moves = states.flatMap((from) =>
      states.filter((to) => canMove(from, to)).map((to) => `${from}>${to}`),
    )
    expect(moves).toEqual([
      'draft>open',
      'draft>cancelled',
      'open>confirmed',
      'open>not_filled',
      'open>cancelled',
      'confirmed>completed',
      'confirmed>cancelled',
    ])
    expect(() => assertMove('completed', 'open')).toThrow()
  })
  it('confirms at the minimum', () => {
    expect([stateAtCutoff(3, 3), stateAtCutoff(2, 3)]).toEqual(['confirmed', 'not_filled'])
  })
})
