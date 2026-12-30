import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import { METRICS, type EngagementEvent, type MessagingGateway } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { alertsFor, publishDeal } from './deals'
import { planningDate, type Business } from './insights'
import { joinDeal } from './joins'
import { drainOutbox } from './outbox'
import { syncEngagement } from './sync'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  DEV = 'demo-homeowner-dev',
  HOUR = 3_600_000
const now = new Date(),
  later = (hours: number) => new Date(now.getTime() + hours * HOUR)
let db: Db, shop: Business

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db, now)
  shop = db.select().from(s.business).get()!
})

const publish = (over: { cutoffDate?: string; maxHomes?: number } = {}) => {
  const serviceDate = planningDate(db, shop.id)
  return publishDeal(
    db,
    estimateProvider,
    site,
    shop,
    {
      areaId: SHERBROOK,
      serviceDate,
      windowStart: '09:00',
      windowEnd: '16:00',
      minHomes: 1,
      maxHomes: 8,
      cutoffDate: addDays(serviceDate, -2),
      customerShare: 0.7,
      ...over,
    },
    now,
  )
}
const alerts = (dealId: string) =>
  db
    .select()
    .from(s.outbox)
    .where(and(eq(s.outbox.metric, METRICS.crewNearby), eq(s.outbox.dealId, dealId)))
    .all()
const sentTo = (dealId: string) =>
  alerts(dealId)
    .filter((e) => e.status === 'sent')
    .map((e) => e.homeownerId)
const people = () => db.select().from(s.homeowner).where(eq(s.homeowner.areaId, SHERBROOK)).all()
const send = (at: Date) => drainOutbox(db, demoGateway(db), () => at)

describe('first look', () => {
  it('tells people who usually respond and new sign-ups first, and the rest a day later', async () => {
    db.insert(s.homeowner)
      .values({
        id: 'new',
        name: 'New',
        address: '1 New Way',
        lat: 40.4,
        lon: -79.9,
        areaId: SHERBROOK,
        signupSource: 'link',
        alertsOn: true,
        isSimulated: true,
      })
      .run()
    db.insert(s.homeownerService).values({ homeownerId: 'new', service: shop.service }).run()
    const d = await publish()
    const first = people()
      .filter((p) => p.isEngaged || p.id === 'new')
      .map((p) => p.id)
      .sort()
    expect(first.length).toBeGreaterThan(1)
    await send(now)
    expect(sentTo(d.id).sort()).toEqual(first)
    expect(alertsFor(db, d.id, now)).toMatchObject({ isMoreComing: true })
    await send(later(23))
    expect(sentTo(d.id)).toHaveLength(first.length)
    await send(later(24))
    expect(sentTo(d.id)).toContain(DEV)
    expect(sentTo(d.id).length).toBe(new Set(sentTo(d.id)).size)
  })
  it('does not bother the rest once the block is full', async () => {
    const d = await publish({ maxHomes: 2 })
    await send(now)
    for (const p of people()
      .filter((x) => x.isEngaged)
      .slice(0, 2))
      expect(joinDeal(db, site, d.id, { homeownerId: p.id }, 'email').ok).toBe(true)
    await send(later(24))
    expect(sentTo(d.id)).not.toContain(DEV)
    expect(alertsFor(db, d.id, later(24)).isMoreComing).toBe(false)
  })
  it('tells everyone at once when a day of waiting would leave too little time', async () => {
    const d = await publish({ cutoffDate: addDays(now.toISOString().slice(0, 10), 1) })
    await send(now)
    expect(sentTo(d.id)).toContain(DEV)
  })
  it('tells everyone at once when nobody would go first', async () => {
    db.update(s.homeowner).set({ isEngaged: false }).run()
    const d = await publish()
    await send(now)
    expect(sentTo(d.id)).toContain(DEV)
  })
})

describe('reading responses from Klaviyo', () => {
  const click = (id: string, dealSlug: string): EngagementEvent => ({
    id,
    kind: 'clicked',
    homeownerId: DEV,
    dealId: null,
    dealSlug,
    channel: 'email',
    occurredAt: now,
  })
  const live = (events: EngagementEvent[]): MessagingGateway => ({
    ...demoGateway(db),
    mode: 'live',
    readEngagement: async () => events,
  })
  it('finds the block from the clicked link, and skips blocks from before a reset', async () => {
    const d = await publish()
    await syncEngagement(
      db,
      live([click('a', d.slug), click('b', 'gone-street-000000')]),
      estimateProvider,
      now,
    )
    const stored = (id: string) =>
      db.select().from(s.engagement).where(eq(s.engagement.klaviyoEventId, id)).get()
    expect([stored('a')?.dealId, stored('b')]).toEqual([d.id, undefined])
  })
  it('keeps comparing with the same standing for a day, so automatic updates do not hide what moved', async () => {
    const d = await publish()
    const snapshots = () =>
      new Set(
        db
          .select()
          .from(s.rankSnapshot)
          .all()
          .map((r) => r.takenAt.getTime()),
      )
    await syncEngagement(db, live([click('a', d.slug)]), estimateProvider, now)
    await syncEngagement(db, live([click('b', d.slug)]), estimateProvider, later(1))
    expect([...snapshots()]).toEqual([now.getTime()])
    await syncEngagement(db, live([click('c', d.slug)]), estimateProvider, later(25))
    expect(snapshots().size).toBe(2)
  })
})
