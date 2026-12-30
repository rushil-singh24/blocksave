import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import { METRICS, NotAllowed, RetryLater, type MessagingGateway } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { simulateNeighbors } from '../demo/simulate'
import { activeJoins, closeDueDeals, currentPrice, pricesFor, publishDeal, type Deal } from './deals'
import { getInsights, planningDate, type Business } from './insights'
import { cancelJoin, joinDeal, type Joiner } from './joins'
import { linkToken, readLinkToken } from './links'
import { eligibleHomeowners } from './matching'
import { drainOutbox } from './outbox'
import { homeAddress, normalizeAddress } from './places'
import { syncEngagement } from './sync'
import { recordVisit } from './visits'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003'
let db: Db, shop: Business, gateway: MessagingGateway

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
  gateway = demoGateway(db)
})

const publish = (over: Partial<Parameters<typeof publishDeal>[4]> = {}, areaId = SHERBROOK) => {
  const serviceDate = planningDate(db, shop.id)
  return publishDeal(db, estimateProvider, site, shop, {
    areaId,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 3,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
    ...over,
  })
}
const neighbor = (d: Deal, i: number, over = {}): Joiner => {
  const a = db.select().from(s.area).where(eq(s.area.id, d.areaId)).get()!
  const address = `${i} Test Way`
  return {
    name: `Person ${i}`,
    email: `p${i}@demo.test`,
    address,
    wantsUpdates: true,
    wantsAlerts: false,
    place: { matchedAddress: address, areaId: a.id, lat: a.lat, lon: a.lon },
    ...over,
  }
}
const events = (metric: string, dealId: string) =>
  db
    .select()
    .from(s.outbox)
    .where(eq(s.outbox.metric, metric))
    .all()
    .filter((e) => e.dealId === dealId)

describe('seed', () => {
  it('gives every area a visible reason, uses all four actions and nobody has an email', async () => {
    const { areas } = await getInsights(db, estimateProvider, shop)
    expect(new Set(areas.map((a) => a.action))).toEqual(new Set(['email', 'both', 'flyers', 'wait']))
    expect(db.select().from(s.homeowner).all()).toHaveLength(60)
    expect(
      db
        .select()
        .from(s.homeowner)
        .all()
        .every((h) => h.email === null && h.isSimulated),
    ).toBe(true)
    expect(
      db
        .select()
        .from(s.homeowner)
        .all()
        .some((h) => h.isFatigued),
    ).toBe(true)
  })
})

describe('after a local reset', () => {
  it('ignores tiredness Klaviyo remembers for simulated people, and keeps it for real ones', async () => {
    const [one, two] = db.select().from(s.homeowner).where(eq(s.homeowner.areaId, SHERBROOK)).all()
    db.update(s.homeowner).set({ isSimulated: false }).where(eq(s.homeowner.id, two!.id)).run()
    const { fatigued, engaged } = await gateway.readSegments()
    const isTired = (id: string) =>
      db.select().from(s.homeowner).where(eq(s.homeowner.id, id)).get()!.isFatigued
    await syncEngagement(
      db,
      {
        ...gateway,
        readSegments: async () => ({ fatigued: new Set([...fatigued, one!.id, two!.id]), engaged }),
      },
      estimateProvider,
    )
    expect([isTired(one!.id), isTired(two!.id)]).toEqual([false, true])
    expect(fatigued.size).toBeGreaterThan(0)
    expect([...fatigued].every(isTired)).toBe(true)
  })
})

describe('publishing', () => {
  it('freezes prices and alerts each eligible person once', async () => {
    const expected = eligibleHomeowners(db, shop.service, planningDate(db, shop.id), SHERBROOK).length
    const d = await publish()
    db.update(s.business).set({ basePriceCents: 50000 }).run()
    expect(pricesFor(db, d.id)[0]!.priceCents).toBe(18900)
    expect(expected).toBeGreaterThan(5)
    expect(events(METRICS.crewNearby, d.id)).toHaveLength(expected)
  })
  it('skips people who are fatigued, paused, opted out or already booked that week', async () => {
    const date = planningDate(db, shop.id)
    const [a, b, c, e] = eligibleHomeowners(db, shop.service, date, SHERBROOK)
    db.update(s.homeowner).set({ isFatigued: true }).where(eq(s.homeowner.id, a!.id)).run()
    db.update(s.homeowner)
      .set({ pausedUntil: new Date(Date.now() + 1e9) })
      .where(eq(s.homeowner.id, b!.id))
      .run()
    db.update(s.homeowner).set({ alertsOn: false }).where(eq(s.homeowner.id, c!.id)).run()
    const d = await publish()
    joinDeal(db, site, d.id, { homeownerId: e!.id }, 'email')
    const left = eligibleHomeowners(db, shop.service, date, SHERBROOK).map((p) => p.id)
    for (const p of [a, b, c, e]) expect(left).not.toContain(p!.id)
  })
})

describe('planning ahead', () => {
  it('lets an owner book a later week, then moves on to the next free one', async () => {
    const first = planningDate(db, shop.id)
    await publish({ serviceDate: first, cutoffDate: addDays(first, -2) })
    expect(planningDate(db, shop.id)).toBe(addDays(first, 7))
  })
})

describe('joining', () => {
  it('fills the last spot once, then says it is full', async () => {
    const d = await publish({ minHomes: 2, maxHomes: 2 })
    joinDeal(db, site, d.id, neighbor(d, 0), 'link')
    const results = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => joinDeal(db, site, d.id, neighbor(d, i + 1), 'link')),
    )
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.reason === 'full')).toHaveLength(19)
    expect(activeJoins(db, d.id)).toHaveLength(2)
  })
  it('rejects a second join from the same home or person, and a home that is too far away', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, neighbor(d, 1), 'link')
    expect(joinDeal(db, site, d.id, neighbor(d, 1, { email: 'other@demo.test' }), 'link')).toMatchObject({
      reason: 'duplicate',
    })
    expect(joinDeal(db, site, d.id, neighbor(d, 2, { email: 'p1@demo.test' }), 'link')).toMatchObject({
      reason: 'duplicate',
    })
    const far = db.select().from(s.area).where(eq(s.area.id, '420032023003')).get()!
    expect(
      joinDeal(
        db,
        site,
        d.id,
        neighbor(d, 3, { place: { matchedAddress: 'far', areaId: far.id, lat: far.lat, lon: far.lon } }),
        'link',
      ),
    ).toMatchObject({ reason: 'too_far' })
  })
  it('keeps a reached price after a cancellation and tells only earlier joiners about drops', async () => {
    const d = await publish()
    const joined = [1, 2, 3].map((i) => joinDeal(db, site, d.id, neighbor(d, i), 'link'))
    const price = () =>
      currentPrice(pricesFor(db, d.id), db.select().from(s.deal).where(eq(s.deal.id, d.id)).get()!.peakHomes)
    const reached = price()
    expect(reached).toBe(pricesFor(db, d.id)[2]!.priceCents)
    expect(events(METRICS.priceDropped, d.id)).toHaveLength(3) // 1 person at the second join, 2 at the third
    const last = joined[2]!
    expect(last.ok && cancelJoin(db, last.joinId)).toBe(true)
    expect(activeJoins(db, d.id)).toHaveLength(2)
    expect(price()).toBe(reached)
  })
  it('signs up for alerts only when that separate box is ticked', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, neighbor(d, 1), 'link')
    joinDeal(db, site, d.id, neighbor(d, 2, { wantsAlerts: true }), 'link')
    const alerts = (email: string) =>
      db.select().from(s.homeowner).where(eq(s.homeowner.email, email)).get()!.alertsOn
    expect([alerts('p1@demo.test'), alerts('p2@demo.test')]).toEqual([false, true])
  })
  it('settles at cutoff once', async () => {
    const full = await publish(),
      empty = await publish({}, '420031517003')
    ;[1, 2, 3].forEach((i) => joinDeal(db, site, full.id, neighbor(full, i), 'link'))
    joinDeal(db, site, empty.id, neighbor(empty, 9), 'link')
    const later = new Date(Date.now() + 60 * 86_400_000)
    expect([closeDueDeals(db, site, later), closeDueDeals(db, site, later)]).toEqual([2, 0])
    const state = (id: string) => db.select().from(s.deal).where(eq(s.deal.id, id)).get()!.state
    expect([state(full.id), state(empty.id)]).toEqual(['confirmed', 'not_filled'])
    expect([
      events(METRICS.dealConfirmed, full.id).length,
      events(METRICS.dealNotFilled, empty.id).length,
    ]).toEqual([3, 1])
    expect(joinDeal(db, site, full.id, neighbor(full, 4), 'link')).toMatchObject({ reason: 'closed' })
  })
})

describe('outbox', () => {
  it('lets people join while Klaviyo is down, then sends later with the same id', async () => {
    const d = await publish()
    let up = false
    const ids: string[] = []
    const flaky: MessagingGateway = {
      ...gateway,
      mode: 'live',
      send: async (e) => {
        ids.push(e.id)
        if (!up) throw new RetryLater('503', 5_000)
      },
    }
    expect(joinDeal(db, site, d.id, { homeownerId: 'demo-homeowner-dev' }, 'email').ok).toBe(true)
    expect(await drainOutbox(db, flaky)).toMatchObject({ sent: 0, failed: 0 })
    up = true
    expect((await drainOutbox(db, flaky)).sent).toBe(0) // still waiting out Retry-After
    const later = () => new Date(Date.now() + 10_000)
    expect((await drainOutbox(db, flaky, later)).sent).toBeGreaterThan(0)
    const joinedId = events(METRICS.dealJoined, d.id)[0]!.id
    expect(ids.filter((id) => id === joinedId)).toHaveLength(2)
  })
  it('records an address that is not on the allowlist as blocked and never retries it', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, neighbor(d, 1), 'link')
    const strict: MessagingGateway = {
      ...gateway,
      send: async (e) => {
        if (e.metric === METRICS.dealJoined) throw new NotAllowed()
      },
    }
    expect(await drainOutbox(db, strict)).toMatchObject({ blocked: 1, failed: 0 })
    expect(events(METRICS.dealJoined, d.id).map((e) => e.status)).toEqual(['blocked'])
    expect((await drainOutbox(db, strict)).blocked).toBe(0)
  })
  it('subscribes only after a ticked box, before that person’s events, and never from an old request', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, neighbor(d, 1, { wantsUpdates: false }), 'link')
    joinDeal(db, site, d.id, neighbor(d, 2), 'link')
    const order: string[] = []
    const spy: MessagingGateway = {
      ...gateway,
      subscribe: async (p) => {
        order.push(`subscribe ${p.email}`)
      },
      send: async (e) => {
        if (e.metric === METRICS.dealJoined) order.push(`joined ${e.person.email}`)
      },
    }
    await drainOutbox(db, spy)
    expect(order.filter((o) => o.startsWith('subscribe'))).toEqual(['subscribe p2@demo.test'])
    expect(order.indexOf('subscribe p2@demo.test')).toBeLessThan(order.indexOf('joined p2@demo.test'))

    joinDeal(db, site, d.id, neighbor(d, 3), 'link')
    order.length = 0
    expect((await drainOutbox(db, spy, () => new Date(Date.now() + 2 * 3_600_000))).failed).toBe(1)
    expect(order).toEqual(['joined p3@demo.test'])
  })
})

describe('the loop', () => {
  it('changes the next ranking after people respond, and says why', async () => {
    const before = (await getInsights(db, estimateProvider, shop)).areas
    const target = before.find((a) => a.areaId === SHERBROOK)!
    const d = await publish()
    await drainOutbox(db, gateway)
    // The exact demo path: the "Simulate neighbors" button, then Dev from his email.
    expect(await simulateNeighbors(db, demoGateway(db), site, d.id)).toEqual({ joined: 4, looked: 4 })
    recordVisit(db, { dealId: d.id, channel: 'email', visitorId: 'dev', homeownerId: 'demo-homeowner-dev' })
    expect(joinDeal(db, site, d.id, { homeownerId: 'demo-homeowner-dev' }, 'email').ok).toBe(true)
    await drainOutbox(db, gateway)
    expect(await syncEngagement(db, gateway, estimateProvider)).toBeGreaterThan(0)
    expect(await syncEngagement(db, gateway, estimateProvider)).toBe(0)
    const after = (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === SHERBROOK)!
    expect(after.rank).toBeLessThan(target.rank)
    expect(after.change).toMatch(/^Up from number \d after more responses/)
  })
  it('counts a flyer scan for the area on the flyer, once per visitor', async () => {
    const d = await publish()
    const flyer = db.select().from(s.flyerBatch).where(eq(s.flyerBatch.dealId, d.id)).get()!
    const scans = async () =>
      (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === SHERBROOK)!.flyerScans
    const before = await scans()
    for (const visitorId of ['v1', 'v1', 'v2'])
      recordVisit(db, { dealId: d.id, channel: 'flyer', visitorId, homeownerId: null, flyerCode: flyer.code })
    recordVisit(db, {
      dealId: d.id,
      channel: 'flyer',
      visitorId: 'v3',
      homeownerId: null,
      flyerCode: 'made-up',
    })
    expect(await scans()).toBe(before + 2)
    expect(events(METRICS.dealViewed, d.id)).toHaveLength(0)
  })
})

describe('links and addresses', () => {
  it('accepts only an untouched link for the same deal', () => {
    const token = linkToken(site.authSecret, 'deal', 'person')
    expect(readLinkToken(site.authSecret, 'deal', token)).toBe('person')
    expect(readLinkToken(site.authSecret, 'other', token)).toBeNull()
    expect(readLinkToken(site.authSecret, 'deal', token.replace('person', 'someone'))).toBeNull()
  })
  it('keeps units in one building apart and shows them to the crew', () => {
    expect(homeAddress('12 MAIN ST, PITTSBURGH, PA', '12 Main Street apt 3b')).toBe(
      '12 MAIN ST, PITTSBURGH, PA, Unit 3B',
    )
    expect(homeAddress('12 MAIN ST', '12 Main St')).toBe('12 MAIN ST')
    expect(normalizeAddress('12  Main St.')).toBe('12 main st')
  })
})
