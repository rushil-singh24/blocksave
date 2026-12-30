import { and, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { clearDatabase, seedDemo } from '../demo/seed'
import { simulateNeighbors } from '../demo/simulate'
import { channelsByArea } from './channels'
import { acrossBlockSave, ownResults } from './dashboard'
import { activeJoins, closeDueDeals, publishDeal } from './deals'
import { getInsights, planningDate, type Business } from './insights'
import { joinDeal } from './joins'
import { drainOutbox } from './outbox'
import { blockResults, completeDeal, ownedDeal } from './results'
import { syncEngagement } from './sync'
import { recordVisit } from './visits'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SOLWAY = '420031403003',
  SHERBROOK = '420031408003',
  MINNESOTA = '420031517003',
  GRAFTON = '420031106002',
  HAREX = '420031918001',
  ROSEGARDEN = '420032023003'
let db: Db, shop: Business

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).where(eq(s.business.id, 'demo-business')).get()!
})

const businessNamed = (id: string) => db.select().from(s.business).where(eq(s.business.id, id)).get()!
const labelOf = (id: string) => db.select().from(s.area).where(eq(s.area.id, id)).get()!.label
const completedOf = (businessId: string) =>
  db
    .select()
    .from(s.deal)
    .where(and(eq(s.deal.businessId, businessId), eq(s.deal.state, 'completed')))
    .all()
const openBlock = (over: Partial<Parameters<typeof publishDeal>[4]> = {}) => {
  const serviceDate = planningDate(db, shop.id)
  return publishDeal(db, estimateProvider, site, shop, {
    areaId: SHERBROOK,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 2,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
    ...over,
  })
}

describe('sample companies', () => {
  it('have past work but no login, homeowners, alerts, events or flyers', () => {
    const others = db
      .select()
      .from(s.business)
      .all()
      .filter((b) => b.id !== shop.id)
    expect(others).toHaveLength(6)
    expect(others.every((b) => b.isSimulated && completedOf(b.id).length > 0)).toBe(true)
    expect(
      db
        .select()
        .from(s.account)
        .where(
          inArray(
            s.account.userId,
            others.map((b) => b.ownerId),
          ),
        )
        .all(),
    ).toEqual([])
    const ids = others.flatMap((b) => completedOf(b.id).map((d) => d.id))
    expect(db.select().from(s.outbox).where(inArray(s.outbox.dealId, ids)).all()).toEqual([])
    expect(db.select().from(s.dealAlert).where(inArray(s.dealAlert.dealId, ids)).all()).toEqual([])
    expect(db.select().from(s.engagement).where(inArray(s.engagement.dealId, ids)).all()).toEqual([])
    expect(
      db
        .select()
        .from(s.dealJoin)
        .where(inArray(s.dealJoin.dealId, ids))
        .all()
        .every((j) => j.homeownerId === null && j.channel === 'link'),
    ).toBe(true)
  })
  it('come out the same on every run, after clearing', async () => {
    const homes = () =>
      db
        .select({ dealId: s.dealJoin.dealId, address: s.dealJoin.address, lat: s.dealJoin.lat })
        .from(s.dealJoin)
        .all()
    const before = homes()
    clearDatabase(db)
    await seedDemo(db)
    expect(homes()).toEqual(before)
  })
  it('leave the demo story alone: Sherbrook Street goes from number 3 to number 2', async () => {
    const rank = async () =>
      (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === SHERBROOK)!.rank
    expect(await rank()).toBe(3)
    const d = await openBlock({ jobId: 'demo-job' })
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    await drainOutbox(db, demoGateway(db))
    await syncEngagement(db, demoGateway(db), estimateProvider)
    expect(await rank()).toBe(2)
    expect(
      new Set(
        db
          .select()
          .from(s.rankSnapshot)
          .all()
          .map((r) => r.businessId),
      ),
    ).toEqual(new Set([shop.id]))
  })
})

describe('own results', () => {
  it('add up to the Results page of every completed block', () => {
    const own = ownResults(db, shop.id)
    const pages = completedOf(shop.id).map((d) => blockResults(db, d).figures)
    const sum = (pick: (f: (typeof pages)[number]) => number) =>
      pages.reduce((total, f) => total + pick(f), 0)
    expect(pages.length).toBeGreaterThan(3)
    expect(own).toMatchObject({
      revenueCents: sum((f) => f.revenueCents),
      homes: sum((f) => f.homes),
      savedMinutes: sum((f) => f.savedMinutes),
    })
    for (const rows of [own.areas, own.months]) {
      expect(rows.reduce((total, r) => total + r.revenueCents, 0)).toBe(own.revenueCents)
      expect(rows.reduce((total, r) => total + r.homes, 0)).toBe(own.homes)
    }
    expect(own.blocks).toEqual({ filled: 6, opened: 12, stillOpen: 0, completed: 6 })
    expect(own.areas[0]!.areaId).toBe(SOLWAY)
  })
  it('list only homes this business served', async () => {
    const d = await openBlock({ jobId: 'demo-job' })
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    closeDueDeals(db, site, new Date(d.cutoffAt.getTime() + 1))
    const before = ownResults(db, shop.id)
    expect(before.customers.some((c) => c.dealId === d.id)).toBe(false)
    const [customer, neighbor, missed] = activeJoins(db, d.id)
    completeDeal(db, site, shop.id, d.id, [customer!.id, neighbor!.id])
    const after = ownResults(db, shop.id).customers
    expect(after).toHaveLength(before.customers.length + 2)
    expect(after.map((c) => c.joinId)).not.toContain(missed!.id)
    expect(after.find((c) => c.joinId === customer!.id)).toMatchObject({
      name: 'Joan Whitfield',
      channel: 'customer',
      label: labelOf(SHERBROOK),
      priceCents: blockResults(db, ownedDeal(db, shop.id, d.id)!).figures.priceCents,
    })
    const mine = new Set(
      db
        .select()
        .from(s.deal)
        .where(eq(s.deal.businessId, shop.id))
        .all()
        .map((x) => x.id),
    )
    expect(after.every((c) => mine.has(c.dealId))).toBe(true)
  })
  it('are empty for a business with no history', () => {
    expect(ownResults(db, 'someone-else')).toEqual({
      revenueCents: 0,
      homes: 0,
      savedMinutes: 0,
      blocks: { filled: 0, opened: 0, stillOpen: 0, completed: 0 },
      months: [],
      areas: [],
      customers: [],
    })
  })
  it('never return a count of 1 to 4 alerts', () => {
    const sherbrook = () => ownResults(db, shop.id).areas.find((a) => a.areaId === SHERBROOK)!
    expect(sherbrook()).toMatchObject({ alerts: 13, responseRate: 5 / 13 })
    const people = db
      .select({ id: s.engagement.homeownerId })
      .from(s.engagement)
      .where(and(eq(s.engagement.areaId, SHERBROOK), eq(s.engagement.kind, 'received')))
      .all()
    db.delete(s.engagement)
      .where(
        inArray(
          s.engagement.homeownerId,
          people.slice(3).map((p) => p.id),
        ),
      )
      .run()
    expect(sherbrook()).toMatchObject({ alerts: null, responseRate: null })
  })
})

describe('a block over several neighborhoods', () => {
  it('counts each home, alert, scan and flyer where it happened, and no outside customer as a join', async () => {
    const d = await openBlock({ jobId: 'demo-job', extraAreaIds: [SOLWAY, ROSEGARDEN] })
    // A day later, everyone has heard.
    await drainOutbox(db, demoGateway(db), () => new Date(Date.now() + 24 * 3_600_000))
    const before = channelsByArea(db, shop.id)
    const row = (rows: typeof before, id: string) => rows.find((a) => a.areaId === id)!
    // Rosegarden Road has 2 people, so its count is hidden and enters no other total.
    expect([
      row(before, SHERBROOK).alerts,
      row(before, SOLWAY).alerts,
      row(before, ROSEGARDEN).alerts,
    ]).toEqual([26, 42, null])

    const batch = db
      .select()
      .from(s.flyerBatch)
      .where(and(eq(s.flyerBatch.dealId, d.id), eq(s.flyerBatch.areaId, SOLWAY)))
      .get()!
    db.update(s.flyerBatch).set({ handedOut: 60 }).where(eq(s.flyerBatch.id, batch.id)).run()
    recordVisit(db, {
      dealId: d.id,
      channel: 'flyer',
      visitorId: 'v1',
      homeownerId: null,
      flyerCode: batch.code,
    })
    const [solway, other] = db.select().from(s.homeowner).where(eq(s.homeowner.areaId, SOLWAY)).all()
    expect(joinDeal(db, site, d.id, { homeownerId: solway!.id }, 'flyer').ok).toBe(true)
    expect(joinDeal(db, site, d.id, { homeownerId: other!.id }, 'email').ok).toBe(true)

    const after = channelsByArea(db, shop.id)
    expect(row(after, SOLWAY)).toMatchObject({
      flyers: 60,
      flyerScans: 1,
      flyerJoins: 1,
      emailJoins: row(before, SOLWAY).emailJoins + 1,
    })
    expect(row(after, SHERBROOK)).toEqual(row(before, SHERBROOK))

    closeDueDeals(db, site, new Date(d.cutoffAt.getTime() + 1))
    const own = () => new Map(ownResults(db, shop.id).areas.map((a) => [a.areaId, a]))
    const was = own()
    completeDeal(
      db,
      site,
      shop.id,
      d.id,
      activeJoins(db, d.id).map((j) => j.id),
    )
    const is = own()
    expect(is.get(SOLWAY)!.homes - was.get(SOLWAY)!.homes).toBe(2)
    expect(is.get(SHERBROOK)!.homes - was.get(SHERBROOK)!.homes).toBe(1)
    expect(is.get(ROSEGARDEN)).toMatchObject({ visits: 0, homes: 0 })
  })
})

describe('across BlockSave', () => {
  const shown = (b: Business) => acrossBlockSave(db, b).areas
  const at = (b: Business, areaId: string) => shown(b).find((a) => a.areaId === areaId)

  it('combines everyone in a neighborhood and gives no names, prices, money or addresses', () => {
    const solway = at(shop, SOLWAY)!
    const deals = db
      .select()
      .from(s.deal)
      .where(and(eq(s.deal.areaId, SOLWAY), eq(s.deal.state, 'completed')))
      .all()
    const served = db
      .select()
      .from(s.dealJoin)
      .where(
        inArray(
          s.dealJoin.dealId,
          deals.map((d) => d.id),
        ),
      )
      .all().length
    expect(solway).toEqual({
      areaId: SOLWAY,
      label: labelOf(SOLWAY),
      visits: deals.length,
      homes: served,
      companies: 7,
      services: expect.any(Array),
    })
    expect(solway.services[0]).toBe('Gutter cleaning')
    const text = JSON.stringify(acrossBlockSave(db, shop))
    for (const b of db.select().from(s.business).all()) expect(text).not.toContain(b.name)
    expect(text).not.toMatch(/Simulated House|[Cc]ents|\$/)
  })
  it('hides neighborhoods with too few companies, with or without any work in them', () => {
    const { areas, hidden } = acrossBlockSave(db, shop)
    expect(hidden).toEqual([GRAFTON, HAREX, ROSEGARDEN].map(labelOf).sort())
    expect(areas.map((a) => a.label)).not.toEqual(expect.arrayContaining([labelOf(GRAFTON)]))
  })
  it('does not count the viewer toward the minimum, so subtracting your own work never leaves one or two companies', () => {
    // Cut Minnesota Street down to the viewer and two others: three companies in all.
    const windows = completedOf('sample-windows').find((d) => d.areaId === MINNESOTA)!
    expect(at(shop, MINNESOTA)!.companies).toBe(4)
    db.delete(s.deal).where(eq(s.deal.id, windows.id)).run()
    expect(at(shop, MINNESOTA)).toBeUndefined()
    // Someone who has not worked there sees three companies they cannot take apart.
    expect(at(businessNamed('sample-windows'), MINNESOTA)!.companies).toBe(3)
    // Whatever is shown to anyone, removing their own work leaves at least three companies.
    for (const b of db.select().from(s.business).all()) {
      for (const a of shown(b)) {
        const others = new Set(
          db
            .select()
            .from(s.deal)
            .where(and(eq(s.deal.areaId, a.areaId), eq(s.deal.state, 'completed')))
            .all()
            .map((d) => d.businessId)
            .filter((id) => id !== b.id),
        )
        expect(others.size).toBeGreaterThanOrEqual(3)
      }
    }
  })
  it('keeps an owner’s own wording for "other" private', () => {
    db.update(s.business)
      .set({ service: 'other', customService: 'Lena’s moth removal' })
      .where(eq(s.business.id, 'sample-pests'))
      .run()
    expect(JSON.stringify(acrossBlockSave(db, shop))).not.toContain('moth')
  })
})
