import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { publishDeal, type Deal } from './deals'
import {
  flyerUrl,
  handedOutInput,
  opensOnPhones,
  ownFlyer,
  saveHandedOut,
  signedUpIn,
  suggestedFlyers,
} from './flyers'
import { getInsights, planningDate, type Business } from './insights'
import { recordVisit } from './visits'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const GRAFTON = '420031106002',
  SOLWAY = '420031403003',
  ELMER = '420030703001'
let db: Db, shop: Business, other: Business, deal: Deal

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
  db.insert(s.user).values({ id: 'rival', name: 'Rival', email: 'rival@demo.test', role: 'business' }).run()
  other = db
    .insert(s.business)
    .values({ ...shop, id: 'rival-shop', ownerId: 'rival', name: 'Rival Gutters' })
    .returning()
    .get()
  const serviceDate = planningDate(db, shop.id)
  deal = await publishDeal(db, estimateProvider, site, shop, {
    areaId: GRAFTON,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 3,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
  })
})

const handedOut = () =>
  db.select().from(s.flyerBatch).where(eq(s.flyerBatch.dealId, deal.id)).get()!.handedOut
const inRanking = async () =>
  (await getInsights(db, estimateProvider, shop)).areas.find((a) => a.areaId === GRAFTON)!

describe('ownership', () => {
  it('shows a flyer only to the business that owns the block', () => {
    expect(ownFlyer(db, shop.id, deal.id)?.deal.id).toBe(deal.id)
    expect(ownFlyer(db, other.id, deal.id)).toBeNull()
    expect(ownFlyer(db, shop.id, 'missing')).toBeNull()
  })
  it('refuses to save a count for another business', () => {
    expect(saveHandedOut(db, other.id, deal.id, 900)).toBe(false)
    expect(handedOut()).toBe(0)
  })
})

describe('counts', () => {
  it('replaces the total, and the ranking uses it', async () => {
    expect((await inRanking()).flyersHandedOut).toBe(0)
    saveHandedOut(db, shop.id, deal.id, 100)
    saveHandedOut(db, shop.id, deal.id, 150)
    expect(handedOut()).toBe(150)
    expect((await inRanking()).flyersHandedOut).toBe(150)
  })
  it('counts only flyer scans of this block, once per visitor', () => {
    const { code } = ownFlyer(db, shop.id, deal.id)!.batch
    const scan = (visitorId: string, flyerCode: string) =>
      recordVisit(db, { dealId: deal.id, channel: 'flyer', visitorId, homeownerId: null, flyerCode })
    scan('a', code)
    scan('a', code)
    scan('b', code)
    scan('c', 'not-a-code')
    recordVisit(db, { dealId: deal.id, channel: 'link', visitorId: 'd', homeownerId: null })
    expect(ownFlyer(db, shop.id, deal.id)!.scans).toBe(2)
  })
  it('accepts whole numbers within reason', () => {
    for (const ok of ['0', '150', ' 25 ', '5000']) expect(handedOutInput.safeParse(ok).data).toBe(Number(ok))
    for (const bad of ['', '-5', '12.5', '1e3', 'ten', '5001', '9'.repeat(400)])
      expect(handedOutInput.safeParse(bad).success).toBe(false)
  })
})

describe('a block for several neighborhoods', () => {
  const SITE_DATE = () => planningDate(db, shop.id)
  const wide = () =>
    publishDeal(db, estimateProvider, site, shop, {
      areaId: GRAFTON,
      extraAreaIds: [SOLWAY],
      serviceDate: SITE_DATE(),
      windowStart: '09:00',
      windowEnd: '16:00',
      minHomes: 3,
      maxHomes: 8,
      cutoffDate: addDays(SITE_DATE(), -2),
      customerShare: 0.7,
    })
  it('keeps a code, scans and paper for each one', async () => {
    const d = await wide()
    const main = ownFlyer(db, shop.id, d.id)!,
      extra = ownFlyer(db, shop.id, d.id, SOLWAY)!
    expect(main.areas.map((a) => a.id)).toEqual([GRAFTON, SOLWAY])
    expect([main.place.id, extra.place.id]).toEqual([GRAFTON, SOLWAY])
    expect(extra.batch.code).not.toBe(main.batch.code)
    recordVisit(db, {
      dealId: d.id,
      channel: 'flyer',
      visitorId: 'a',
      homeownerId: null,
      flyerCode: extra.batch.code,
    })
    expect(saveHandedOut(db, shop.id, d.id, 75, SOLWAY)).toBe(true)
    const after = [undefined, SOLWAY].map((id) => ownFlyer(db, shop.id, d.id, id)!)
    expect(after.map((f) => [f.scans, f.batch.handedOut])).toEqual([
      [0, 0],
      [1, 75],
    ])
  })
  it('refuses a neighborhood the block does not cover, and another business', async () => {
    const d = await wide()
    for (const id of [ELMER, 'missing', '', 'null']) {
      expect(ownFlyer(db, shop.id, d.id, id)).toBeNull()
      expect(saveHandedOut(db, shop.id, d.id, 10, id)).toBe(false)
    }
    expect(saveHandedOut(db, other.id, d.id, 10, SOLWAY)).toBe(false)
    expect(
      db
        .select()
        .from(s.flyerBatch)
        .where(eq(s.flyerBatch.dealId, d.id))
        .all()
        .map((b) => b.handedOut),
    ).toEqual([0, 0])
  })
  it('hides how many signed up when it is fewer than 5', () => {
    expect(signedUpIn(db, SOLWAY)).toBe(14)
    expect(signedUpIn(db, GRAFTON)).toBeNull()
  })
})

describe('paper', () => {
  it('suggests half the homes, in bundles of 25', () => {
    expect([598, 450, 100, 1, 0].map(suggestedFlyers)).toEqual([300, 225, 50, 25, 0])
  })
  it('points at the short flyer address, and knows when a phone cannot open it', () => {
    expect(flyerUrl(site, 'abc')).toBe('http://localhost:3000/f/abc')
    for (const url of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000'])
      expect(opensOnPhones(url)).toBe(false)
    for (const url of ['http://192.168.1.20:3000', 'https://blocksave.example'])
      expect(opensOnPhones(url)).toBe(true)
  })
})
