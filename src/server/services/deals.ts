import { randomBytes } from 'node:crypto'
import { and, asc, eq, isNull, lte } from 'drizzle-orm'
import { z } from 'zod'
import { FIRST_LOOK } from '@/domain/config'
import { localDate, localTime, showDate, showTime } from '@/domain/dates'
import { assertMove, stateAtCutoff } from '@/domain/deal-state'
import { blockHopMinutes } from '@/domain/geo'
import { priceTable, withOwnPrices, type PriceLevel } from '@/domain/pricing'
import { serviceName } from '@/domain/services'
import { METRICS } from '@/integrations/messaging/types'
import type { RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import { area, business, deal, dealAlert, dealJoin, dealPrice, flyerBatch, job, outbox } from '../db/schema'
import type { Business } from './insights'
import { linkToken } from './links'
import { eligibleHomeowners } from './matching'
import { enqueue } from './outbox'
import { normalizeAddress, roundTrip } from './places'

const date = z.iso.date('Choose a date')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time')

/** More than this is no longer one trip. */
export const MAX_EXTRA_AREAS = 4

export const dealInput = z
  .object({
    areaId: z.string().min(1),
    serviceDate: date,
    windowStart: time,
    windowEnd: time,
    minHomes: z.coerce.number().int().min(2, 'At least 2 homes').max(12),
    maxHomes: z.coerce.number().int().min(2, 'At least 2 homes').max(12, 'At most 12 homes'),
    cutoffDate: date,
    customerShare: z.coerce.number().min(0).max(1),
    /** Other neighborhoods offered the same block. */
    extraAreaIds: z
      .array(z.string())
      .max(MAX_EXTRA_AREAS, `Choose up to ${MAX_EXTRA_AREAS} more neighborhoods`)
      .optional(),
    /** Work already booked outside BlockSave that this block is built around. */
    jobId: z.string().optional(),
    /** The owner's own prices in cents, one per range. Left out, the suggested prices are used. */
    ownPrices: z.array(z.number().int()).optional(),
  })
  .refine((d) => d.maxHomes >= d.minHomes, { path: ['maxHomes'], message: 'Must be at least the minimum' })
  .refine((d) => d.windowEnd > d.windowStart, { path: ['windowEnd'], message: 'Must be after the start' })
  .refine((d) => d.cutoffDate < d.serviceDate, {
    path: ['cutoffDate'],
    message: 'Must be before the work day',
  })
  .refine((d) => d.cutoffDate >= localDate(new Date()), {
    path: ['cutoffDate'],
    message: 'Must be today or later',
  })

export type DealInput = z.output<typeof dealInput>
export const CUTOFF_TIME = '20:00'

export interface Site {
  appUrl: string
  authSecret: string
}

export type Deal = typeof deal.$inferSelect

/** With a homeowner id this is their personal link. `via` keeps visits from inside the app out of the email counts. */
export function dealUrl(
  site: Site,
  d: Pick<Deal, 'id' | 'slug'>,
  homeownerId?: string,
  via: 'email' | 'link' = 'email',
): string {
  return `${site.appUrl}/d/${d.slug}${homeownerId ? `?via=${via}&h=${linkToken(site.authSecret, d.id, homeownerId)}` : ''}`
}

/** Facts every message about a deal needs. */
export function dealFacts(db: Db, d: Deal) {
  const shop = db.select().from(business).where(eq(business.id, d.businessId)).get()!
  const place = db.select({ label: area.label }).from(area).where(eq(area.id, d.areaId)).get()!
  return {
    deal_id: d.id,
    area_id: d.areaId,
    area_label: place.label,
    business: shop.name,
    service: shop.service,
    service_label: serviceName(shop.service, shop.customService).toLowerCase().replace('hvac', 'HVAC'),
    service_date: showDate(d.serviceDate),
    arrival_window: `${showTime(d.windowStart)} to ${showTime(d.windowEnd)}`,
    join_by: showDate(localDate(d.cutoffAt)),
    is_simulated: d.isSimulated,
  }
}

/** The street strip as data, so an email can draw it. Labels mark the first, current and last price. */
export function streetFor(prices: PriceLevel[], homesJoined: number, peakHomes = homesJoined) {
  const level = Math.max(1, peakHomes)
  return prices.map((p) => ({
    home: p.homes,
    joined: p.homes <= homesJoined,
    current: p.homes === level,
    label:
      p.homes === level || ((p.homes === 1 || p.homes === prices.length) && Math.abs(p.homes - level) > 1)
        ? `$${p.priceCents / 100}`
        : '',
  }))
}

export const pricesFor = (db: Db, dealId: string): PriceLevel[] =>
  db
    .select({
      homes: dealPrice.homes,
      priceCents: dealPrice.priceCents,
      savedMinutes: dealPrice.savedMinutes,
    })
    .from(dealPrice)
    .where(eq(dealPrice.dealId, dealId))
    .orderBy(asc(dealPrice.homes))
    .all()

export const activeJoins = (db: Db, dealId: string) =>
  db
    .select()
    .from(dealJoin)
    .where(and(eq(dealJoin.dealId, dealId), isNull(dealJoin.cancelledAt)))
    .orderBy(asc(dealJoin.createdAt))
    .all()

/** Homes that joined on BlockSave. A customer the business booked itself is on the block, but we never contact them. */
export const membersOf = <T extends { homeownerId: string | null }>(joins: T[]) =>
  joins.filter((j): j is T & { homeownerId: string } => j.homeownerId !== null)

/** Every neighborhood a deal is offered to, its own first. */
export function areasOf(db: Db, d: Pick<Deal, 'id' | 'areaId'>) {
  return db
    .select({
      id: area.id,
      label: area.label,
      homes: area.homes,
      lat: area.lat,
      lon: area.lon,
      boundary: area.boundary,
      code: flyerBatch.code,
    })
    .from(flyerBatch)
    .innerJoin(area, eq(area.id, flyerBatch.areaId))
    .where(eq(flyerBatch.dealId, d.id))
    .all()
    .sort((a, b) => Number(b.id === d.areaId) - Number(a.id === d.areaId) || a.label.localeCompare(b.label))
}

/** Something the owner can fix. The message is shown to them. */
export class DealProblem extends Error {}

/** Everyone in a deal pays the price of the most homes it ever reached. */
export const currentPrice = (prices: PriceLevel[], peakHomes: number) =>
  prices[Math.min(Math.max(peakHomes, 1), prices.length) - 1]!.priceCents

/** Freezes the price table, creates a flyer code per neighborhood and queues one alert per matched homeowner, all at once. */
export async function publishDeal(
  db: Db,
  provider: RoutingProvider,
  site: Site,
  shop: Business,
  input: DealInput,
  now = new Date(),
): Promise<Deal> {
  const extraIds = [...new Set(input.extraAreaIds ?? [])].filter((id) => id !== input.areaId)
  const areas = [input.areaId, ...extraIds].map((id) => db.select().from(area).where(eq(area.id, id)).get())
  const [place, ...extra] = areas.filter((a) => a !== undefined)
  if (!place || areas.includes(undefined))
    throw new DealProblem('That neighborhood is not available. Choose another.')
  const drive = await roundTrip(db, provider, { lat: shop.baseLat, lon: shop.baseLon }, place)
  const suggested = priceTable(input.maxHomes, {
    ...shop,
    customerShare: input.customerShare,
    roundTripMinutes: drive.minutes,
    hopMinutes: blockHopMinutes(place, extra),
  })
  const prices = input.ownPrices ? withOwnPrices(suggested, input.ownPrices) : suggested
  if (typeof prices === 'string') throw new DealProblem(prices)

  return db.transaction(
    (tx) => {
      const booked = input.jobId
        ? tx
            .select()
            .from(job)
            .where(and(eq(job.id, input.jobId), eq(job.businessId, shop.id)))
            .get()
        : undefined
      if (input.jobId && !booked) throw new DealProblem('That job is no longer on your calendar.')
      if (booked && (booked.dealId || booked.areaId !== place.id || booked.serviceDate !== input.serviceDate))
        throw new DealProblem(
          'That job already has a block, or is on another day or in another neighborhood.',
        )

      assertMove('draft', 'open')
      const created = tx
        .insert(deal)
        .values({
          slug: `${place.label
            .split(',')[0]!
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')}-${randomBytes(3).toString('hex')}`,
          businessId: shop.id,
          areaId: place.id,
          state: 'open',
          serviceDate: input.serviceDate,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          minHomes: input.minHomes,
          maxHomes: input.maxHomes,
          cutoffAt: localTime(input.cutoffDate, CUTOFF_TIME),
          customerShare: input.customerShare,
          roundTripMinutes: drive.minutes,
          peakHomes: booked ? 1 : 0,
          publishedAt: now,
          isSimulated: shop.isSimulated,
        })
        .returning()
        .get()
      tx.insert(dealPrice)
        .values(prices.map((p) => ({ dealId: created.id, ...p })))
        .run()
      tx.insert(flyerBatch)
        .values(
          [place, ...extra].map((a) => ({
            code: randomBytes(5).toString('hex'),
            dealId: created.id,
            areaId: a.id,
          })),
        )
        .run()
      const homeKey = booked && normalizeAddress(booked.address)
      if (booked && homeKey) {
        // The crew is already going there, so this customer is the first home. They pay the same price as everyone else.
        tx.insert(dealJoin)
          .values({
            dealId: created.id,
            homeKey,
            name: booked.customerName,
            address: booked.address,
            lat: booked.lat,
            lon: booked.lon,
            channel: 'customer',
            createdAt: now,
          })
          .run()
        tx.update(job).set({ dealId: created.id }).where(eq(job.id, booked.id)).run()
      }

      const people = [place, ...extra]
        .flatMap((a) => eligibleHomeowners(db, shop.service, input.serviceDate, a.id, now))
        .filter((p) => normalizeAddress(p.address) !== homeKey)
      const heardBefore = new Set(
        tx
          .selectDistinct({ id: dealAlert.homeownerId })
          .from(dealAlert)
          .all()
          .map((a) => a.id),
      )
      if (people.length)
        tx.insert(dealAlert)
          .values(people.map((p) => ({ dealId: created.id, homeownerId: p.id })))
          .run()
      const facts = dealFacts(db, created)
      const startHomes = booked ? 2 : 1
      const alerts = (group: typeof people) =>
        group.map((p) => ({
          id: `crew-nearby:${created.id}:${p.id}`,
          metric: METRICS.crewNearby,
          homeownerId: p.id,
          dealId: created.id,
          properties: {
            ...facts,
            start_price: currentPrice(prices, startHomes) / 100,
            best_price: prices.at(-1)!.priceCents / 100,
            best_price_homes: prices.find((l) => l.priceCents === prices.at(-1)!.priceCents)!.homes,
            min_homes: created.minHomes,
            street: streetFor(prices, booked ? 1 : 0),
            link: dealUrl(site, created, p.id),
          },
        }))
      // People who usually respond hear first, and so do new ones, who have not had a chance to. The rest hear only if there are spots left.
      const first = people.filter((p) => p.isEngaged || !heardBefore.has(p.id))
      const nextTurn = new Date(now.getTime() + FIRST_LOOK.waitHours * 3_600_000)
      const canWait =
        first.length > 0 &&
        created.cutoffAt.getTime() - nextTurn.getTime() >= FIRST_LOOK.noticeHours * 3_600_000
      enqueue(tx, alerts(canWait ? first : people), now)
      if (canWait) enqueue(tx, alerts(people.filter((p) => !first.includes(p))), nextTurn)
      return created
    },
    { behavior: 'immediate' },
  )
}

/** Who has had the alert so far, and whether more people are waiting for their turn. */
export function alertsFor(
  db: Db,
  dealId: string,
  now = new Date(),
): { homeownerIds: string[]; isMoreComing: boolean } {
  const all = db
    .select({ id: outbox.homeownerId, at: outbox.occurredAt })
    .from(outbox)
    .where(and(eq(outbox.dealId, dealId), eq(outbox.metric, METRICS.crewNearby)))
    .all()
  return {
    homeownerIds: all.filter((a) => a.at <= now).map((a) => a.id),
    isMoreComing: all.some((a) => a.at > now),
  }
}

/** Settles every open deal whose cutoff has passed. Safe to run as often as you like. */
export function closeDueDeals(db: Db, site: Site, now = new Date()): number {
  const due = db
    .select()
    .from(deal)
    .where(and(eq(deal.state, 'open'), lte(deal.cutoffAt, now)))
    .all()
  for (const { id } of due) {
    db.transaction(
      (tx) => {
        const d = tx.select().from(deal).where(eq(deal.id, id)).get()
        if (d?.state !== 'open') return
        const joins = activeJoins(db, id)
        const next = stateAtCutoff(joins.length, d.minHomes)
        assertMove(d.state, next)
        tx.update(deal).set({ state: next }).where(eq(deal.id, id)).run()
        const facts = dealFacts(db, d)
        const finalPrice = currentPrice(pricesFor(db, id), d.peakHomes) / 100
        enqueue(
          tx,
          membersOf(joins).map((j) =>
            next === 'confirmed'
              ? {
                  id: `deal-confirmed:${j.id}`,
                  metric: METRICS.dealConfirmed,
                  homeownerId: j.homeownerId,
                  dealId: id,
                  properties: {
                    ...facts,
                    final_price: finalPrice,
                    homes_joined: joins.length,
                    email_ok: j.wantsUpdates,
                    street: streetFor(pricesFor(db, id), joins.length, d.peakHomes),
                    link: dealUrl(site, d, j.homeownerId),
                  },
                }
              : {
                  id: `deal-not-filled:${j.id}`,
                  metric: METRICS.dealNotFilled,
                  homeownerId: j.homeownerId,
                  dealId: id,
                  properties: {
                    ...facts,
                    homes_joined: joins.length,
                    min_homes: d.minHomes,
                    email_ok: j.wantsUpdates,
                    next_step: 'You will not be charged. We will tell you when a crew is nearby again.',
                  },
                },
          ),
          now,
        )
      },
      { behavior: 'immediate' },
    )
  }
  return due.length
}
