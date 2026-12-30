import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, localDate } from '@/domain/dates'
import { METRICS } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { activeJoins, closeDueDeals, currentPrice, pricesFor, publishDeal, type Deal } from './deals'
import { blocksFor } from './homeowners'
import type { Business } from './insights'
import { addJob, calendarFor, jobInput, removeJob, type Job } from './jobs'
import { joinDeal, type Joiner } from './joins'
import { blockResults, completeDeal } from './results'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  SOLWAY = '420031403003',
  MINNESOTA = '420031517003'
const date = addDays(localDate(new Date()), 24)
let db: Db, shop: Business, booked: Job

const center = (id: string) => db.select().from(s.area).where(eq(s.area.id, id)).get()!
const publish = (over: Partial<Parameters<typeof publishDeal>[4]> = {}) =>
  publishDeal(db, estimateProvider, site, shop, {
    areaId: SHERBROOK,
    serviceDate: date,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 2,
    maxHomes: 8,
    cutoffDate: addDays(date, -2),
    customerShare: 0.7,
    jobId: booked.id,
    ...over,
  })
const neighbor = (i: number, areaId = SHERBROOK): Joiner => {
  const { lat, lon } = center(areaId)
  return {
    name: `Person ${i}`,
    email: `n${i}@demo.test`,
    address: `${i} Test Way`,
    wantsUpdates: true,
    wantsAlerts: false,
    place: { matchedAddress: `${i} Test Way`, areaId, lat, lon },
  }
}
const eventsFor = (d: Deal) => db.select().from(s.outbox).where(eq(s.outbox.dealId, d.id)).all()

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).where(eq(s.business.id, 'demo-business')).get()!
  const { lat, lon } = center(SHERBROOK)
  booked = addJob(
    db,
    shop,
    {
      customerName: 'Nora Outside',
      address: '77 Known Lane',
      serviceDate: date,
      windowStart: '09:00',
      windowEnd: '12:00',
    },
    { matchedAddress: '77 Known Lane, Pittsburgh', areaId: SHERBROOK, lat, lon },
  )
})

describe('a block around a customer booked elsewhere', () => {
  it('counts the customer as the first home, so the first neighbor already pays less', async () => {
    const d = await publish()
    const prices = pricesFor(db, d.id)
    expect(activeJoins(db, d.id)).toMatchObject([
      { name: 'Nora Outside', channel: 'customer', homeownerId: null },
    ])
    const result = joinDeal(db, site, d.id, neighbor(1), 'link')
    expect(result).toMatchObject({ ok: true, homesJoined: 2, priceCents: currentPrice(prices, 2) })
    expect(currentPrice(prices, 2)).toBeLessThan(currentPrice(prices, 1))
    expect(eventsFor(d).find((e) => e.metric === METRICS.crewNearby)!.properties.start_price).toBe(
      currentPrice(prices, 2) / 100,
    )
  })

  it('never sends Klaviyo anything about that customer, from opening to completion', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, neighbor(1), 'link')
    joinDeal(db, site, d.id, neighbor(2), 'link')
    closeDueDeals(db, site, new Date(d.cutoffAt.getTime() + 1))
    const ids = activeJoins(db, d.id).map((j) => j.id)
    expect(completeDeal(db, site, shop.id, d.id, ids)).toEqual({ ok: true, served: 3 })
    const events = eventsFor(d)
    expect(events.filter((e) => e.metric === METRICS.jobCompleted)).toHaveLength(2)
    expect(JSON.stringify(events)).not.toMatch(/Nora|Known Lane/)
    const { figures, channels } = blockResults(db, { ...d, state: 'completed', peakHomes: 3 })
    expect(figures).toMatchObject({ homes: 3, revenueCents: 3 * currentPrice(pricesFor(db, d.id), 3) })
    expect(channels).toContainEqual({ channel: 'customer', homes: 1 })
  })

  it('goes ahead with one neighbor, and keeps the job on the calendar if nobody joins', async () => {
    const alone = await publish()
    closeDueDeals(db, site, new Date(alone.cutoffAt.getTime() + 1))
    expect(db.select().from(s.deal).where(eq(s.deal.id, alone.id)).get()!.state).toBe('not_filled')
    expect(calendarFor(db, shop.id, date, date).jobs.map((j) => j.job.id)).toEqual([booked.id])
  })

  it('shows a job with an open block once, and will not remove it', async () => {
    const d = await publish()
    const day = calendarFor(db, shop.id, date, date)
    expect([day.jobs.length, day.blocks.map((b) => b.deal.id)]).toEqual([0, [d.id]])
    expect(removeJob(db, shop.id, booked.id)).toBe(false)
  })

  it('refuses a job that is taken, on another day, elsewhere, or someone else’s', async () => {
    await expect(publish({ serviceDate: addDays(date, 1) })).rejects.toThrow(/another day/)
    await expect(publish({ areaId: SOLWAY })).rejects.toThrow(/another neighborhood/)
    await expect(
      publishDeal(
        db,
        estimateProvider,
        site,
        { ...shop, id: 'someone-else' },
        {
          areaId: SHERBROOK,
          serviceDate: date,
          windowStart: '09:00',
          windowEnd: '16:00',
          minHomes: 2,
          maxHomes: 8,
          cutoffDate: addDays(date, -2),
          customerShare: 0.7,
          jobId: booked.id,
        },
      ),
    ).rejects.toThrow(/no longer/)
    await publish()
    await expect(publish()).rejects.toThrow(/already has a block/)
    expect(removeJob(db, 'someone-else', booked.id)).toBe(false)
  })

  it('validates what the owner types', () => {
    const bad = jobInput.safeParse({
      customerName: '',
      address: 'x',
      serviceDate: '2020-01-01',
      windowStart: '12:00',
      windowEnd: '09:00',
    })
    expect(bad.success).toBe(false)
  })
})

describe('one block for several neighborhoods', () => {
  it('alerts them all, shares one price, and gives each its own flyer code', async () => {
    const d = await publish({ extraAreaIds: [SOLWAY, MINNESOTA, SOLWAY] })
    const flyers = db.select().from(s.flyerBatch).where(eq(s.flyerBatch.dealId, d.id)).all()
    expect(new Set(flyers.map((f) => f.areaId))).toEqual(new Set([SHERBROOK, SOLWAY, MINNESOTA]))
    expect(new Set(flyers.map((f) => f.code)).size).toBe(3)
    const alerted = new Set(
      eventsFor(d)
        .filter((e) => e.metric === METRICS.crewNearby)
        .map((e) => db.select().from(s.homeowner).where(eq(s.homeowner.id, e.homeownerId)).get()!.areaId),
    )
    expect(alerted).toEqual(new Set([SHERBROOK, SOLWAY, MINNESOTA]))
    expect(joinDeal(db, site, d.id, neighbor(5, MINNESOTA), 'link').ok).toBe(true)
    const someone = db.select().from(s.homeowner).where(eq(s.homeowner.areaId, SOLWAY)).get()!
    expect(blocksFor(db, someone).nearby.map((b) => b.deal.id)).toContain(d.id)
  })

  it('never discounts more for farther homes, and refuses an unknown neighborhood', async () => {
    const wide = pricesFor(db, (await publish({ extraAreaIds: [MINNESOTA] })).id)
    db.update(s.job).set({ dealId: null }).run()
    const near = pricesFor(db, (await publish()).id)
    wide.forEach((p, i) => expect(p.priceCents).toBeGreaterThanOrEqual(near[i]!.priceCents))
    await expect(publish({ jobId: undefined, extraAreaIds: ['nowhere'] })).rejects.toThrow(/not available/)
  })

  it('uses the owner’s own prices, and refuses ones that rise', async () => {
    await expect(publish({ ownPrices: [18900, 15000, 16000, 12000, 11000] })).rejects.toThrow(/cannot go up/)
    expect(
      pricesFor(db, (await publish({ ownPrices: [18900, 15000, 14000, 12000, 11000] })).id).map(
        (p) => p.priceCents / 100,
      ),
    ).toEqual([189, 150, 140, 140, 120, 120, 120, 110])
  })
})
