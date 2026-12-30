import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { NEARBY } from '@/domain/config'
import { addDays, localDate } from '@/domain/dates'
import { blockHopMinutes } from '@/domain/geo'
import { priceTable } from '@/domain/pricing'
import { rankingSteps } from '@/domain/ranking'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { demoGateway } from '@/integrations/messaging/demo'
import { seedDemo } from '../demo/seed'
import { simulateNeighbors } from '../demo/simulate'
import { pricesFor, publishDeal } from './deals'
import { getInsights, nearbyAreas, type Business } from './insights'
import { addJob, calendarFor, jobInput, ownJob, removeJob } from './jobs'
import { joinDeal } from './joins'
import { drainOutbox } from './outbox'
import { locate } from './places'
import { syncEngagement } from './sync'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  ROSEGARDEN = '420032023003'
let db: Db, shop: Business
const areaOf = (id: string) => db.select().from(s.area).where(eq(s.area.id, id)).get()!

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).where(eq(s.business.id, 'demo-business')).get()!
})

describe('neighborhoods close enough to share a trip', () => {
  it('lists them nearest first, without the main one or anywhere far away', () => {
    const near = nearbyAreas(db, shop, areaOf(SHERBROOK))
    const minutes = near.map((a) => a.driveMinutes)
    expect(near.length).toBeGreaterThan(1)
    expect(near.map((a) => a.id)).not.toContain(SHERBROOK)
    expect(near.map((a) => a.id)).not.toContain(ROSEGARDEN)
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b))
    expect(Math.max(...minutes)).toBeLessThanOrEqual(NEARBY.driveMinutes)
  })
  it('stays inside the shop’s travel radius', () => {
    expect(nearbyAreas(db, { ...shop, serviceRadiusMiles: 1 }, areaOf(SHERBROOK))).toEqual([])
  })
  it('gives the builder the same prices the server freezes', async () => {
    const main = areaOf(SHERBROOK),
      extra = nearbyAreas(db, shop, main).slice(0, 4),
      date = addDays(localDate(new Date()), 20)
    const d = await publishDeal(db, estimateProvider, site, shop, {
      areaId: SHERBROOK,
      extraAreaIds: extra.map((a) => a.id),
      serviceDate: date,
      windowStart: '09:00',
      windowEnd: '16:00',
      minHomes: 3,
      maxHomes: 8,
      cutoffDate: addDays(date, -2),
      customerShare: 0.7,
    })
    const inBrowser = priceTable(8, {
      ...shop,
      customerShare: 0.7,
      roundTripMinutes: d.roundTripMinutes,
      hopMinutes: blockHopMinutes(main, extra),
    })
    expect(pricesFor(db, d.id)).toEqual(inBrowser)
  })
})

describe('how a neighborhood is ranked', () => {
  it('uses its real numbers, and none of them when fewer than 5 people signed up', async () => {
    const { areas } = await getInsights(db, estimateProvider, shop)
    const textOf = (id: string) =>
      rankingSteps(
        areas.find((a) => a.areaId === id)!,
        shop,
      )
        .map((row) => row.join(' '))
        .join('\n')
    expect(textOf(SHERBROOK)).toMatch(
      /All 13 people signed up[\s\S]*% of alerts[\s\S]*Homes expected[\s\S]*after paying the crew/,
    )
    expect(textOf(ROSEGARDEN)).toContain('Fewer than 5 people signed up')
    expect(textOf(ROSEGARDEN)).not.toMatch(/\b2 people|%|Homes expected|earns/)
  })
  it('leaves out every figure that would reveal a small count of people or alerts', async () => {
    const { areas } = await getInsights(db, estimateProvider, shop)
    const real = areas.find((a) => a.areaId === SHERBROOK)!
    const text = (over: object) => JSON.stringify(rankingSteps({ ...real, ...over }, shop))
    expect(text({ eligible: 3 })).toContain('Fewer than 5 of the 13')
    expect(text({ eligible: 3 })).not.toMatch(/"3 |about \d|\$/)
    expect(text({ alerted: 4, engaged: 2, joined: 1 })).not.toMatch(/of 4|%|\$/)
    expect(text({ alerted: 0, engaged: 0, joined: 0 })).toContain('No alerts sent yet')
  })
  it('counts joins on this owner’s blocks only', async () => {
    const joinsFor = async (b: Business) =>
      (await getInsights(db, estimateProvider, b)).areas.find((a) => a.areaId === SHERBROOK)!.ownJoins
    db.insert(s.user)
      .values({ id: 'other-owner', name: 'Other', email: 'other-owner@demo.test', role: 'business' })
      .run()
    const other = db
      .insert(s.business)
      .values({ ...shop, id: 'other-shop', ownerId: 'other-owner' })
      .returning()
      .get()
    expect([await joinsFor(shop), await joinsFor(other)]).toEqual([3, 0])
  })
})

describe('the owner’s calendar', () => {
  it('adds a job at an address that works offline, and lets only its owner see or remove it', async () => {
    const date = addDays(localDate(new Date()), 10)
    const input = jobInput.parse({
      customerName: ' Lee Ortiz ',
      address: '9002 Sherbrook Street',
      serviceDate: date,
      windowStart: '09:00',
      windowEnd: '11:00',
    })
    const before = calendarFor(db, shop.id, date, date).jobs.length
    const job = addJob(db, shop, input, (await locate(db, input.address))!)
    expect(job).toMatchObject({ customerName: 'Lee Ortiz', areaId: SHERBROOK, dealId: null })
    expect(calendarFor(db, shop.id, date, date).jobs).toHaveLength(before + 1)
    expect(calendarFor(db, 'someone-else', date, date).jobs).toHaveLength(0)
    expect(ownJob(db, 'someone-else', job.id)).toBeUndefined()
    expect(removeJob(db, 'someone-else', job.id)).toBe(false)
    expect(removeJob(db, shop.id, job.id)).toBe(true)
    expect(calendarFor(db, shop.id, date, date).jobs).toHaveLength(before)
  })
})

describe('the demo story', () => {
  it.each([[[]], [['420031517003']]])(
    'moves Sherbrook Street from number 3 to 2, with extra neighborhoods %j',
    async (extraAreaIds) => {
      const rank = async () =>
        (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === SHERBROOK)!.rank
      expect(await rank()).toBe(3)
      const booked = ownJob(db, shop.id, 'demo-job')!
      const d = await publishDeal(db, estimateProvider, site, shop, {
        areaId: SHERBROOK,
        jobId: booked.id,
        extraAreaIds,
        serviceDate: booked.serviceDate,
        windowStart: '09:00',
        windowEnd: '16:00',
        minHomes: 2,
        maxHomes: 8,
        cutoffDate: addDays(booked.serviceDate, -2),
        customerShare: 0.7,
      })
      expect(joinDeal(db, site, d.id, { homeownerId: 'demo-homeowner-dev' }, 'link').ok).toBe(true)
      expect(await simulateNeighbors(db, demoGateway(db), site, d.id)).toEqual({ joined: 4, looked: 4 })
      await drainOutbox(db, demoGateway(db))
      await syncEngagement(db, demoGateway(db), estimateProvider)
      expect(await rank()).toBe(2)
    },
  )
})
