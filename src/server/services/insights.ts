import { and, count, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { DEFAULT_CUSTOMER_SHARE, PLANNING, PRIVACY_FLOOR } from '@/domain/config'
import { localDate, planningWeeks, weekOf, workDay } from '@/domain/dates'
import { milesBetween, type Point } from '@/domain/geo'
import { rankAreas, type AreaResponse, type RankedArea } from '@/domain/ranking'
import type { RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import { area, business, deal, dealJoin, engagement, flyerBatch, homeowner, rankSnapshot, syncCursor, visit } from '../db/schema'
import { eligibleHomeowners } from './matching'
import { roundTrip } from './places'

export type Business = typeof business.$inferSelect
type Deal = typeof deal.$inferSelect
export const DEFAULT_MIN_HOMES = 3

export interface AreaInsight extends RankedArea {
  homes: number
  center: Point
  boundary: unknown
  isEstimate: boolean
  joins: number
  /** Clicked or joined in the last 90 days, from the Klaviyo segment. */
  lately: number
  hasSmallCount: boolean
  /** Places moved since the last sync that brought news. Positive is up. */
  moved: number
  change: string | null
}

export interface Insights {
  planningDate: string
  areas: AreaInsight[]
  syncedAt: Date | null
}

export interface PlanningWeek {
  monday: string
  workDay: string
  booked: { dealId: string; label: string; state: Deal['state'] }[]
}

/** The weeks an owner can plan, with what is already booked in each. */
export function upcomingWeeks(db: Db, businessId: string, now = new Date()): PlanningWeek[] {
  const deals = db.select({ dealId: deal.id, label: area.label, state: deal.state, date: deal.serviceDate }).from(deal).innerJoin(area, eq(area.id, deal.areaId))
    .where(and(eq(deal.businessId, businessId), inArray(deal.state, ['open', 'confirmed', 'completed']))).orderBy(deal.serviceDate).all()
  return planningWeeks(localDate(now), PLANNING.weeks, PLANNING.leadDays).map((monday) => ({
    monday, workDay: workDay(monday),
    booked: deals.filter((d) => weekOf(d.date).start === monday).map(({ dealId, label, state }) => ({ dealId, label, state })),
  }))
}

/** The first week with nothing booked, so the ranking always answers "where next?". */
export function planningDate(db: Db, businessId: string, now = new Date()): string {
  const weeks = upcomingWeeks(db, businessId, now)
  return (weeks.find((w) => w.booked.length === 0) ?? weeks[0]!).workDay
}

async function areaResponses(db: Db, provider: RoutingProvider, shop: Business, date: string) {
  const base = { lat: shop.baseLat, lon: shop.baseLon }
  const areas = db.select().from(area).all().filter((a) => milesBetween(base, a) <= shop.serviceRadiusMiles)
  const tally = (rows: { areaId: string; n: number }[]) => new Map(rows.map((r) => [r.areaId, r.n]))

  const signedUp = tally(db.select({ areaId: homeowner.areaId, n: count() }).from(homeowner).where(eq(homeowner.alertsOn, true)).groupBy(homeowner.areaId).all())
  const lately = tally(db.select({ areaId: homeowner.areaId, n: count() }).from(homeowner).where(and(eq(homeowner.alertsOn, true), eq(homeowner.isEngaged, true))).groupBy(homeowner.areaId).all())
  const joins = tally(db.select({ areaId: deal.areaId, n: count() }).from(dealJoin).innerJoin(deal, eq(deal.id, dealJoin.dealId)).where(and(isNull(dealJoin.cancelledAt), ne(dealJoin.channel, 'customer'))).groupBy(deal.areaId).all())
  const scans = tally(db.select({ areaId: visit.areaId, n: count() }).from(visit).where(eq(visit.channel, 'flyer')).groupBy(visit.areaId).all())
  const flyers = tally(db.select({ areaId: flyerBatch.areaId, n: sql<number>`sum(${flyerBatch.handedOut})` }).from(flyerBatch).groupBy(flyerBatch.areaId).all())

  const eligible = new Map<string, number>()
  for (const person of eligibleHomeowners(db, shop.service, date)) eligible.set(person.areaId, (eligible.get(person.areaId) ?? 0) + 1)

  // One response per person per deal, counted only for people who were alerted, so a rate cannot pass 100%.
  const pairs = new Map<string, { areaId: string; kinds: Set<string> }>()
  for (const e of db.select().from(engagement).all()) {
    if (!e.dealId) continue
    const key = `${e.dealId}:${e.homeownerId}`
    const pair = pairs.get(key) ?? { areaId: e.areaId, kinds: new Set<string>() }
    pair.kinds.add(e.kind)
    pairs.set(key, pair)
  }
  const alerted = [...pairs.values()].filter((p) => p.kinds.has('received'))
  const ENGAGED = ['clicked', 'viewed', 'joined']

  return Promise.all(
    areas.map(async (a) => {
      const drive = await roundTrip(db, provider, base, a)
      const here = alerted.filter((p) => p.areaId === a.id)
      const response: AreaResponse = {
        areaId: a.id, label: a.label, roundTripMinutes: drive.minutes, hopMinutes: a.hopMinutes,
        signedUp: signedUp.get(a.id) ?? 0, eligible: eligible.get(a.id) ?? 0,
        alerted: here.length,
        engaged: here.filter((p) => ENGAGED.some((k) => p.kinds.has(k))).length,
        joined: here.filter((p) => p.kinds.has('joined')).length,
        flyersHandedOut: flyers.get(a.id) ?? 0, flyerScans: scans.get(a.id) ?? 0,
      }
      return { response, homes: a.homes, center: { lat: a.lat, lon: a.lon }, boundary: a.boundary, isEstimate: drive.isEstimate, joins: joins.get(a.id) ?? 0, lately: lately.get(a.id) ?? 0 }
    }),
  )
}

function describeChange(now: RankedArea, before: { rank: number; engaged: number; joined: number; flyerScans: number } | undefined): string | null {
  if (!before || before.rank === now.rank) return null
  const direction = now.rank < before.rank ? 'Up' : 'Down'
  const news = [
    [now.engaged - before.engaged, 'more response', 'more responses'],
    [now.joined - before.joined, 'more join', 'more joins'],
    [now.flyerScans - before.flyerScans, 'more flyer scan', 'more flyer scans'],
  ].filter(([n]) => (n as number) > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
  const from = `${direction} from number ${before.rank}`
  if (news.length) return `${from} after ${news.join(' and ')}.`
  return `${from}, because other neighborhoods changed.`
}

export async function getInsights(db: Db, provider: RoutingProvider, shop: Business, now = new Date(), date = planningDate(db, shop.id, now)): Promise<Insights> {
  const rows = await areaResponses(db, provider, shop, date)
  const extra = new Map(rows.map((r) => [r.response.areaId, r]))
  const latest = db.select({ at: rankSnapshot.takenAt }).from(rankSnapshot).where(eq(rankSnapshot.businessId, shop.id)).orderBy(desc(rankSnapshot.takenAt)).get()
  const before = new Map(
    latest ? db.select().from(rankSnapshot).where(and(eq(rankSnapshot.businessId, shop.id), eq(rankSnapshot.takenAt, latest.at))).all().map((s) => [s.areaId, s]) : [],
  )
  const ranked = rankAreas(rows.map((r) => r.response), { ...shop, customerShare: DEFAULT_CUSTOMER_SHARE, minHomes: DEFAULT_MIN_HOMES })
  return {
    planningDate: date,
    syncedAt: db.select({ at: syncCursor.syncedAt }).from(syncCursor).orderBy(desc(syncCursor.syncedAt)).get()?.at ?? null,
    areas: ranked.map((a) => {
      const { homes, center, boundary, isEstimate, joins, lately } = extra.get(a.areaId)!
      const old = before.get(a.areaId)
      return { ...a, homes, center, boundary, isEstimate, joins, lately, hasSmallCount: a.signedUp < PRIVACY_FLOOR, moved: old ? old.rank - a.rank : 0, change: describeChange(a, old) }
    }),
  }
}
