import { randomBytes } from 'node:crypto'
import { and, asc, eq, isNull, lte } from 'drizzle-orm'
import { z } from 'zod'
import { addDays, localDate, localTime, showDate, showTime } from '@/domain/dates'
import { assertMove, stateAtCutoff } from '@/domain/deal-state'
import { priceTable, type PriceLevel } from '@/domain/pricing'
import { METRICS } from '@/integrations/messaging/types'
import type { RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import { area, business, deal, dealAlert, dealJoin, dealPrice, flyerBatch } from '../db/schema'
import type { Business } from './insights'
import { linkToken } from './links'
import { eligibleHomeowners } from './matching'
import { enqueue } from './outbox'
import { roundTrip } from './places'

const date = z.iso.date('Choose a date')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time')

export const dealInput = z.object({
  areaId: z.string().min(1),
  serviceDate: date,
  windowStart: time,
  windowEnd: time,
  minHomes: z.coerce.number().int().min(2, 'At least 2 homes').max(12),
  maxHomes: z.coerce.number().int().min(2, 'At least 2 homes').max(12, 'At most 12 homes'),
  cutoffDate: date,
  customerShare: z.coerce.number().min(0).max(1),
})
  .refine((d) => d.maxHomes >= d.minHomes, { path: ['maxHomes'], message: 'Must be at least the minimum' })
  .refine((d) => d.windowEnd > d.windowStart, { path: ['windowEnd'], message: 'Must be after the start' })
  .refine((d) => d.cutoffDate < d.serviceDate, { path: ['cutoffDate'], message: 'Must be before the work day' })
  .refine((d) => d.cutoffDate >= localDate(new Date()), { path: ['cutoffDate'], message: 'Must be today or later' })

export type DealInput = z.output<typeof dealInput>
const serviceLabel = (service: string) => service.replaceAll('-', ' ')
export const CUTOFF_TIME = '20:00'
export const defaultCutoff = (serviceDate: string) => addDays(serviceDate, -2)

export interface Site {
  appUrl: string
  authSecret: string
}

export type Deal = typeof deal.$inferSelect

/** With a homeowner id this is their personal link. `via` keeps visits from inside the app out of the email counts. */
export function dealUrl(site: Site, d: Pick<Deal, 'id' | 'slug'>, homeownerId?: string, via: 'email' | 'link' = 'email'): string {
  return `${site.appUrl}/d/${d.slug}${homeownerId ? `?via=${via}&h=${linkToken(site.authSecret, d.id, homeownerId)}` : ''}`
}

/** Facts every message about a deal needs. */
export function dealFacts(db: Db, d: Deal) {
  const shop = db.select().from(business).where(eq(business.id, d.businessId)).get()!
  const place = db.select({ label: area.label }).from(area).where(eq(area.id, d.areaId)).get()!
  return {
    deal_id: d.id, area_id: d.areaId, area_label: place.label, business: shop.name, service: shop.service, service_label: serviceLabel(shop.service),
    service_date: showDate(d.serviceDate), arrival_window: `${showTime(d.windowStart)} to ${showTime(d.windowEnd)}`,
    join_by: showDate(localDate(d.cutoffAt)), is_simulated: d.isSimulated,
  }
}

/** The street strip as data, so an email can draw it. Labels mark the first, current and last price. */
export function streetFor(prices: PriceLevel[], homesJoined: number, peakHomes = homesJoined) {
  const level = Math.max(1, peakHomes)
  return prices.map((p) => ({
    home: p.homes, joined: p.homes <= homesJoined, current: p.homes === level,
    label: p.homes === level || ((p.homes === 1 || p.homes === prices.length) && Math.abs(p.homes - level) > 1) ? `$${p.priceCents / 100}` : '',
  }))
}

export const pricesFor = (db: Db, dealId: string): PriceLevel[] =>
  db.select({ homes: dealPrice.homes, priceCents: dealPrice.priceCents, savedMinutes: dealPrice.savedMinutes }).from(dealPrice).where(eq(dealPrice.dealId, dealId)).orderBy(asc(dealPrice.homes)).all()

export const activeJoins = (db: Db, dealId: string) =>
  db.select().from(dealJoin).where(and(eq(dealJoin.dealId, dealId), isNull(dealJoin.cancelledAt))).orderBy(asc(dealJoin.createdAt)).all()

/** Everyone in a deal pays the price of the most homes it ever reached. */
export const currentPrice = (prices: PriceLevel[], peakHomes: number) => prices[Math.min(Math.max(peakHomes, 1), prices.length) - 1]!.priceCents

/** Freezes the price table, creates the flyer code and queues one alert per matched homeowner, all at once. */
export async function publishDeal(db: Db, provider: RoutingProvider, site: Site, shop: Business, input: DealInput, now = new Date()): Promise<Deal> {
  const place = db.select().from(area).where(eq(area.id, input.areaId)).get()
  if (!place) throw new Error('Unknown area')
  const drive = await roundTrip(db, provider, { lat: shop.baseLat, lon: shop.baseLon }, place)
  const prices = priceTable(input.maxHomes, { ...shop, customerShare: input.customerShare, roundTripMinutes: drive.minutes, hopMinutes: place.hopMinutes })

  return db.transaction((tx) => {
    assertMove('draft', 'open')
    const created = tx.insert(deal).values({
      slug: `${place.label.split(',')[0]!.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomBytes(3).toString('hex')}`,
      businessId: shop.id, areaId: place.id, state: 'open', serviceDate: input.serviceDate, windowStart: input.windowStart, windowEnd: input.windowEnd,
      minHomes: input.minHomes, maxHomes: input.maxHomes, cutoffAt: localTime(input.cutoffDate, CUTOFF_TIME), customerShare: input.customerShare,
      roundTripMinutes: drive.minutes, publishedAt: now, isSimulated: shop.isSimulated,
    }).returning().get()
    tx.insert(dealPrice).values(prices.map((p) => ({ dealId: created.id, ...p }))).run()
    tx.insert(flyerBatch).values({ code: randomBytes(5).toString('hex'), dealId: created.id, areaId: place.id }).run()

    const people = eligibleHomeowners(db, shop.service, input.serviceDate, place.id, now)
    if (people.length) tx.insert(dealAlert).values(people.map((p) => ({ dealId: created.id, homeownerId: p.id }))).run()
    const facts = dealFacts(db, created)
    enqueue(tx, people.map((p) => ({
      id: `crew-nearby:${created.id}:${p.id}`, metric: METRICS.crewNearby, homeownerId: p.id, dealId: created.id,
      properties: { ...facts, start_price: prices[0]!.priceCents / 100, best_price: prices.at(-1)!.priceCents / 100, best_price_homes: prices.length, min_homes: created.minHomes, street: streetFor(prices, 0), link: dealUrl(site, created, p.id) },
    })), now)
    return created
  }, { behavior: 'immediate' })
}

/** Settles every open deal whose cutoff has passed. Safe to run as often as you like. */
export function closeDueDeals(db: Db, site: Site, now = new Date()): number {
  const due = db.select().from(deal).where(and(eq(deal.state, 'open'), lte(deal.cutoffAt, now))).all()
  for (const { id } of due) {
    db.transaction((tx) => {
      const d = tx.select().from(deal).where(eq(deal.id, id)).get()
      if (d?.state !== 'open') return
      const joins = activeJoins(db, id)
      const next = stateAtCutoff(joins.length, d.minHomes)
      assertMove(d.state, next)
      tx.update(deal).set({ state: next }).where(eq(deal.id, id)).run()
      const facts = dealFacts(db, d)
      const finalPrice = currentPrice(pricesFor(db, id), d.peakHomes) / 100
      enqueue(tx, joins.map((j) => next === 'confirmed'
        ? { id: `deal-confirmed:${j.id}`, metric: METRICS.dealConfirmed, homeownerId: j.homeownerId, dealId: id, properties: { ...facts, final_price: finalPrice, homes_joined: joins.length, email_ok: j.wantsUpdates, street: streetFor(pricesFor(db, id), joins.length, d.peakHomes), link: dealUrl(site, d, j.homeownerId) } }
        : { id: `deal-not-filled:${j.id}`, metric: METRICS.dealNotFilled, homeownerId: j.homeownerId, dealId: id, properties: { ...facts, homes_joined: joins.length, min_homes: d.minHomes, email_ok: j.wantsUpdates, next_step: 'You will not be charged. We will tell you when a crew is nearby again.' } },
      ), now)
    }, { behavior: 'immediate' })
  }
  return due.length
}
