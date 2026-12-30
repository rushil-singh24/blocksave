import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, localTime } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import { METRICS } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { simulateNeighbors } from '../demo/simulate'
import { channelsByArea } from './channels'
import { activeJoins, closeDueDeals, publishDeal, type Deal } from './deals'
import { getInsights, planningDate, type Business } from './insights'
import { drainOutbox } from './outbox'
import { blockResults, completeDeal, lessonFor, ownedDeal } from './results'
import { planBlock, showMinutes } from './route-plan'
import { syncEngagement } from './sync'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003'
let db: Db, shop: Business

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
})

const reload = (d: Deal) => ownedDeal(db, shop.id, d.id)!

/** A block that four simulated neighbors joined, past its cutoff. */
async function confirmed(windowEnd = '16:00'): Promise<Deal> {
  const serviceDate = planningDate(db, shop.id)
  const d = await publishDeal(db, estimateProvider, site, shop, {
    areaId: SHERBROOK,
    serviceDate,
    windowStart: '09:00',
    windowEnd,
    minHomes: 3,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
  })
  await drainOutbox(db, demoGateway(db))
  await simulateNeighbors(db, demoGateway(db), site, d.id)
  closeDueDeals(db, site, new Date(d.cutoffAt.getTime() + 1))
  return reload(d)
}
const completedEvents = (d: Deal) =>
  db
    .select()
    .from(s.outbox)
    .where(and(eq(s.outbox.metric, METRICS.jobCompleted), eq(s.outbox.dealId, d.id)))
    .all()

describe('completing a block', () => {
  it('marks the ticked homes, closes the block and queues one event for each', async () => {
    const d = await confirmed()
    const joins = activeJoins(db, d.id)
    expect(joins).toHaveLength(4)
    expect(
      completeDeal(
        db,
        site,
        shop.id,
        d.id,
        joins.slice(0, 3).map((j) => j.id),
      ),
    ).toEqual({ ok: true, served: 3 })
    expect(reload(d).state).toBe('completed')
    expect(activeJoins(db, d.id).map((j) => j.servedAt !== null)).toEqual([true, true, true, false])
    const sent = completedEvents(d)
    expect(sent.map((e) => e.id).sort()).toEqual(
      joins
        .slice(0, 3)
        .map((j) => `job-completed:${j.id}`)
        .sort(),
    )
    expect(sent.every((e) => e.properties.email_ok === true && e.properties.homes_served === 3)).toBe(true)
    for (const j of joins) expect(JSON.stringify(sent)).not.toContain(j.address)
  })
  it('changes nothing the second time, even with other homes ticked', async () => {
    const d = await confirmed()
    const [first, second] = activeJoins(db, d.id)
    completeDeal(db, site, shop.id, d.id, [first!.id])
    const before = activeJoins(db, d.id)
    expect(completeDeal(db, site, shop.id, d.id, [first!.id, second!.id])).toEqual({ ok: true, served: 1 })
    expect(activeJoins(db, d.id)).toEqual(before)
    expect(completedEvents(d)).toHaveLength(1)
  })
  it('refuses another business, no homes, and homes from elsewhere', async () => {
    const d = await confirmed()
    const ids = activeJoins(db, d.id).map((j) => j.id)
    expect(completeDeal(db, site, 'someone-else', d.id, ids)).toEqual({ ok: false, reason: 'not_found' })
    expect(completeDeal(db, site, shop.id, d.id, [])).toEqual({ ok: false, reason: 'nobody' })
    const elsewhere = db
      .select()
      .from(s.dealJoin)
      .where(eq(s.dealJoin.dealId, `demo-deal-${SHERBROOK}-0`))
      .all()
      .map((j) => j.id)
    expect(completeDeal(db, site, shop.id, d.id, elsewhere)).toEqual({ ok: false, reason: 'nobody' })
    expect(reload(d).state).toBe('confirmed')
    expect(completedEvents(d)).toHaveLength(0)
  })
  it('makes a real block wait for its work day, and never completes one that is still open', async () => {
    const d = await confirmed()
    const ids = activeJoins(db, d.id).map((j) => j.id)
    db.update(s.deal).set({ isSimulated: false }).where(eq(s.deal.id, d.id)).run()
    const at = (date: string) => localTime(date, '08:00')
    expect(completeDeal(db, site, shop.id, d.id, ids, at(addDays(d.serviceDate, -1)))).toEqual({
      ok: false,
      reason: 'not_ready',
    })
    db.update(s.deal).set({ state: 'open' }).where(eq(s.deal.id, d.id)).run()
    expect(completeDeal(db, site, shop.id, d.id, ids, at(d.serviceDate))).toEqual({
      ok: false,
      reason: 'not_ready',
    })
    db.update(s.deal).set({ state: 'confirmed' }).where(eq(s.deal.id, d.id)).run()
    expect(completeDeal(db, site, shop.id, d.id, ids, at(d.serviceDate))).toEqual({ ok: true, served: 4 })
  })
})

describe('after completing early', () => {
  it('keeps the week booked, so the neighborhood does not fall in the ranking', async () => {
    const d = await confirmed()
    await syncEngagement(db, demoGateway(db), estimateProvider)
    const rank = async () =>
      (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === SHERBROOK)!.rank
    const before = await rank()
    completeDeal(
      db,
      site,
      shop.id,
      d.id,
      activeJoins(db, d.id).map((j) => j.id),
    )
    expect(planningDate(db, shop.id)).not.toBe(d.serviceDate)
    expect(await rank()).toBe(before)
  })
})

describe('the route', () => {
  it('visits each home once and adds up', async () => {
    const d = await confirmed()
    const joins = activeJoins(db, d.id)
    const plan = planBlock(shop, d, joins)!
    expect(plan.stops.map((x) => x.id).sort()).toEqual(joins.map((j) => j.id).sort())
    expect(plan.stops[0]!.arrives).toBe('9 AM')
    expect(plan.jobMinutes).toBe(4 * 40 - 3 * 5)
    expect(plan.runsLate).toBe(false)
    expect(planBlock(shop, d, [])).toBeNull()
  })
  it('warns when the last job ends after the window, and keeps the clock right past midnight', async () => {
    const d = await confirmed()
    const joins = activeJoins(db, d.id)
    expect(planBlock(shop, { windowStart: '09:00', windowEnd: '11:30' }, joins)!.runsLate).toBe(true)
    expect(planBlock(shop, { windowStart: '22:00', windowEnd: '23:59' }, joins)!.lastJobEnds).toMatch(
      /^12:\d\d AM$/,
    )
  })
  it('writes durations plainly', () => {
    expect([0, 45, 60, 119.6, 95].map(showMinutes)).toEqual([
      '0 min',
      '45 min',
      '1 hr',
      '2 hr',
      '1 hr 35 min',
    ])
  })
})

describe('results', () => {
  it('expects the minimum before anyone joins, then counts only homes served', async () => {
    const d = await confirmed()
    const joins = activeJoins(db, d.id)
    expect(blockResults(db, { ...d, state: 'open', minHomes: 6 })).toMatchObject({
      isFinal: false,
      homesJoined: 4,
      figures: { homes: 6 },
    })
    completeDeal(
      db,
      site,
      shop.id,
      d.id,
      joins.slice(0, 2).map((j) => j.id),
    )
    const { isFinal, homesJoined, figures, channels } = blockResults(db, reload(d))
    expect([isFinal, homesJoined, figures.homes]).toEqual([true, 4, 2])
    expect(channels).toEqual([
      { channel: 'email', homes: 2 },
      { channel: 'flyer', homes: 0 },
      { channel: 'link', homes: 0 },
      { channel: 'customer', homes: 0 },
    ])
  })
  it('says how the neighborhood changed once responses are read back', async () => {
    const d = await confirmed()
    expect(lessonFor(db, d)).toContain('read back yet')
    await syncEngagement(db, demoGateway(db), estimateProvider)
    // 5 of 13 before (38%). Then 8 of 13 more makes 13 of 26 (50%).
    expect(lessonFor(db, d)).toContain('up from 38% to 50%')
  })
})

describe('email against flyers', () => {
  const here = () => channelsByArea(db, shop.id).find((a) => a.areaId === SHERBROOK)!
  it('adds up this business only', () => {
    expect(here()).toMatchObject({
      alerts: 13,
      emailJoins: 3,
      flyers: 100,
      flyerScans: 7,
      flyerJoins: 0,
      verdict: 'email',
    })
    expect(channelsByArea(db, 'someone-else')).toEqual([])
  })
  it('never returns a count of 1 to 4 alerts, alone or inside a total', async () => {
    const d = await confirmed()
    expect(here().alerts).toBe(26)
    const alerts = db
      .select()
      .from(s.outbox)
      .where(and(eq(s.outbox.metric, METRICS.crewNearby), eq(s.outbox.dealId, d.id)))
      .all()
    for (const e of alerts.slice(3)) db.delete(s.outbox).where(eq(s.outbox.id, e.id)).run()
    expect(here()).toMatchObject({ alerts: 13, emailJoins: 3 })
    db.delete(s.outbox)
      .where(eq(s.outbox.dealId, `demo-deal-${SHERBROOK}-0`))
      .run()
    expect(here()).toMatchObject({ alerts: null, emailJoins: 0, verdict: 'not_enough' })
  })
})
