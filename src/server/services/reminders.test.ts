import { and, eq, like } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, localTime } from '@/domain/dates'
import { previewEmail } from '@/integrations/klaviyo/emails'
import { demoGateway } from '@/integrations/messaging/demo'
import { METRICS, RetryLater, type MessagingGateway } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { simulateNeighbors } from '../demo/simulate'
import { channelsByArea } from './channels'
import { activeJoins, closeDueDeals, currentPrice, pricesFor, publishDeal, type Deal } from './deals'
import { pauseAlerts, stopAlerts } from './homeowners'
import { planningDate, type Business } from './insights'
import { cancelJoin, joinDeal } from './joins'
import { readLinkToken } from './links'
import { drainOutbox } from './outbox'
import { queueReminders, remindLookers } from './reminders'
import { completeDeal, lessonFor } from './results'
import { syncEngagement } from './sync'
import { recordVisit } from './visits'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  DEV = 'demo-homeowner-dev'
const HOUR = 3_600_000
let db: Db, shop: Business, d: Deal

const publish = (over: Partial<Parameters<typeof publishDeal>[4]> = {}, now?: Date) => {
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
      minHomes: 3,
      maxHomes: 8,
      cutoffDate: addDays(serviceDate, -2),
      customerShare: 0.7,
      ...over,
    },
    now,
  )
}
const look = (homeownerId: string, now?: Date) =>
  recordVisit(db, { dealId: d.id, channel: 'email', visitorId: homeownerId, homeownerId }, now)
const reminders = () => db.select().from(s.outbox).where(eq(s.outbox.metric, METRICS.closingSoon)).all()
const reminded = () =>
  reminders()
    .map((r) => r.homeownerId)
    .sort()
const beforeCutoff = (hours: number) => new Date(d.cutoffAt.getTime() - hours * HOUR)
const person = (id: string) => db.select().from(s.homeowner).where(eq(s.homeowner.id, id)).get()!
/** Four people from the alert list, none of them Dev. */
const four = () =>
  db
    .select({ id: s.dealAlert.homeownerId })
    .from(s.dealAlert)
    .where(eq(s.dealAlert.dealId, d.id))
    .all()
    .map((r) => r.id)
    .filter((id) => id !== DEV)
    .slice(0, 4) as [string, string, string, string]

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
  d = await publish()
})

describe('who gets a reminder', () => {
  it('is everyone who looked and did not join, once, about a day before the deadline', async () => {
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    expect([queueReminders(db, site), queueReminders(db, site, beforeCutoff(25))]).toEqual([0, 0])
    expect(queueReminders(db, site, beforeCutoff(23))).toBe(4)
    expect([
      queueReminders(db, site, beforeCutoff(23)),
      queueReminders(db, site, beforeCutoff(10)),
      remindLookers(db, site, d.id, d.cutoffAt, beforeCutoff(9)),
    ]).toEqual([0, 0, 0])
    const joined = activeJoins(db, d.id).map((j) => j.homeownerId)
    expect(reminded()).toHaveLength(4)
    expect(reminded().filter((id) => joined.includes(id))).toEqual([])
    expect(
      reminders()
        .map((r) => r.id)
        .sort(),
    ).toEqual(reminded().map((id) => `closing-soon:${d.id}:${id}`))
  })
  it('leaves out people who are paused, resting, stopped, only alerted, or have left the block', () => {
    const [paused, resting, stopped, left] = four()
    for (const id of [paused, resting, stopped, left, DEV]) look(id)
    pauseAlerts(db, paused, 14)
    db.update(s.homeowner).set({ isFatigued: true }).where(eq(s.homeowner.id, resting)).run()
    stopAlerts(db, stopped)
    const join = joinDeal(db, site, d.id, { homeownerId: left }, 'email')
    if (!join.ok) throw new Error(join.reason)
    cancelJoin(db, join.joinId)
    queueReminders(db, site, beforeCutoff(20))
    expect(reminded()).toEqual([DEV])
  })
  it('leaves out a second person from a home that is on the block, including one booked elsewhere', () => {
    const [first, second] = four()
    look(first)
    look(second)
    const { name, address, lat, lon } = person(first)
    db.insert(s.dealJoin)
      .values({
        dealId: d.id,
        homeKey: address
          .toLowerCase()
          .replace(/[^a-z0-9#]+/g, ' ')
          .trim(),
        name,
        address,
        lat,
        lon,
        channel: 'customer',
      })
      .run()
    queueReminders(db, site, beforeCutoff(20))
    expect(reminded()).toEqual([second])
  })
  it('sends nothing about a full or closed block', async () => {
    const [a, b, c] = four()
    db.update(s.deal).set({ minHomes: 2, maxHomes: 2 }).where(eq(s.deal.id, d.id)).run()
    for (const id of [a, b, c]) look(id)
    for (const homeownerId of [a, b]) joinDeal(db, site, d.id, { homeownerId }, 'email')
    expect(queueReminders(db, site, beforeCutoff(20))).toBe(0)
    db.update(s.deal).set({ maxHomes: 8 }).where(eq(s.deal.id, d.id)).run()
    closeDueDeals(db, site, d.cutoffAt)
    expect(remindLookers(db, site, d.id, d.cutoffAt, beforeCutoff(1))).toBe(0)
  })
  it('gives people 6 hours after they first look, and stops 2 hours before the deadline', () => {
    look(DEV, beforeCutoff(10))
    expect([queueReminders(db, site, beforeCutoff(9)), queueReminders(db, site, beforeCutoff(1))]).toEqual([
      0, 0,
    ])
    expect(queueReminders(db, site, beforeCutoff(4))).toBe(1)
  })
  it('sends none for a block opened a few hours before its deadline', () => {
    db.update(s.deal)
      .set({ publishedAt: beforeCutoff(5) })
      .where(eq(s.deal.id, d.id))
      .run()
    look(DEV, beforeCutoff(5))
    for (const h of [4, 3, 2, 1]) expect(queueReminders(db, site, beforeCutoff(h))).toBe(0)
  })
})

describe('what the reminder says', () => {
  it('has the price now, what the next home does to it, the deadline and a personal link', () => {
    const [a, b] = four()
    joinDeal(db, site, d.id, { homeownerId: a }, 'email')
    joinDeal(db, site, d.id, { homeownerId: b }, 'email')
    look(DEV)
    remindLookers(db, site, d.id, new Date())
    const prices = pricesFor(db, d.id)
    const { properties } = reminders()[0]!
    expect(properties).toMatchObject({
      homes_text: '2 homes have',
      price_now: currentPrice(prices, 2) / 100,
      your_price: currentPrice(prices, 3) / 100,
      drops_with_you: true,
      homes_needed: 1,
    })
    expect(properties.deadline).toMatch(/^\w+day, \w+ \d+ at 8 PM$/)
    expect(readLinkToken(site.authSecret, d.id, new URL(String(properties.link)).searchParams.get('h'))).toBe(
      DEV,
    )
    expect(JSON.stringify(properties)).not.toContain(person(DEV).address)
    const mail = previewEmail(METRICS.closingSoon, properties)!
    expect(mail.html).toContain(`If you join, it drops to $${currentPrice(prices, 3) / 100} for everyone.`)
  })
  it('names the next drop when one more home is not enough for it', () => {
    for (const homeownerId of four().slice(0, 3)) joinDeal(db, site, d.id, { homeownerId }, 'email')
    look(DEV)
    remindLookers(db, site, d.id, new Date())
    expect(reminders()[0]!.properties).toMatchObject({
      drops_with_you: false,
      homes_to_next_drop: 2,
      next_price: currentPrice(pricesFor(db, d.id), 5) / 100,
      homes_needed: null,
    })
  })
})

describe('an outage around the deadline', () => {
  const down = (): MessagingGateway => ({
    ...demoGateway(db),
    send: async () => {
      throw new RetryLater('503')
    },
  })
  const sentTo = async (now: Date) => {
    const ids: string[] = []
    await drainOutbox(
      db,
      {
        ...demoGateway(db),
        send: async (e) => {
          if (e.metric === METRICS.closingSoon) ids.push(e.person.id)
        },
      },
      () => now,
    )
    return ids
  }
  it('drops a waiting reminder when that person joins, but still sends the others', async () => {
    const [a] = four()
    look(a)
    look(DEV)
    queueReminders(db, site, beforeCutoff(23))
    await drainOutbox(db, down(), () => beforeCutoff(23))
    expect(reminders().map((r) => r.status)).toEqual(['pending', 'pending'])
    joinDeal(db, site, d.id, { homeownerId: a }, 'email')
    expect(await sentTo(beforeCutoff(20))).toEqual([DEV])
    expect(reminded()).toEqual([DEV])
  })
  it('drops it when the block closes, fills up, or the person stops emails first', async () => {
    look(DEV)
    const wait = async () => {
      queueReminders(db, site, beforeCutoff(23))
      expect(reminded()).toEqual([DEV])
    }
    await wait()
    expect(await sentTo(new Date(d.cutoffAt.getTime() + HOUR))).toEqual([])
    await wait()
    db.update(s.deal).set({ minHomes: 1, maxHomes: 1 }).where(eq(s.deal.id, d.id)).run()
    joinDeal(db, site, d.id, { homeownerId: four()[0] }, 'email')
    expect(await sentTo(beforeCutoff(20))).toEqual([])
    db.update(s.deal).set({ maxHomes: 8 }).where(eq(s.deal.id, d.id)).run()
    await wait()
    stopAlerts(db, DEV)
    expect(await sentTo(beforeCutoff(20))).toEqual([])
    expect(reminded()).toEqual([])
  })
  it('drops one that a stopped process left half sent', async () => {
    look(DEV)
    queueReminders(db, site, beforeCutoff(23))
    db.update(s.outbox)
      .set({ status: 'sending', nextAttemptAt: beforeCutoff(23) })
      .where(eq(s.outbox.metric, METRICS.closingSoon))
      .run()
    joinDeal(db, site, d.id, { homeownerId: DEV }, 'email')
    expect(await sentTo(beforeCutoff(20))).toEqual([])
  })
})

describe('reminders and the figures', () => {
  it('never count as another alert', async () => {
    const gateway = demoGateway(db)
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    await drainOutbox(db, gateway)
    await syncEngagement(db, gateway, estimateProvider)
    const figures = async () => {
      const events = await gateway.readEngagement(new Date(0))
      return {
        received: events.filter((e) => e.kind === 'received').length,
        segments: await gateway.readSegments(),
        lesson: lessonFor(db, d),
        channels: channelsByArea(db, shop.id),
      }
    }
    const before = await figures()
    expect(remindLookers(db, site, d.id, new Date())).toBe(4)
    await drainOutbox(db, gateway)
    expect(reminders().every((r) => r.status === 'sent')).toBe(true)
    expect(await syncEngagement(db, gateway, estimateProvider)).toBe(0)
    expect(await figures()).toEqual(before)
  })
})

describe('the follow-up', () => {
  const followUps = () =>
    db
      .select()
      .from(s.outbox)
      .where(and(eq(s.outbox.metric, METRICS.jobCompleted), like(s.outbox.id, 'job-completed:%')))
      .all()
  const finish = () => {
    closeDueDeals(db, site, d.cutoffAt)
    completeDeal(
      db,
      site,
      shop.id,
      d.id,
      activeJoins(db, d.id).map((j) => j.id),
      localTime(d.serviceDate, '17:00'),
    )
  }
  it('gives the price, the saving and a link that names nobody', async () => {
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    finish()
    const prices = pricesFor(db, d.id)
    expect(followUps()).toHaveLength(4)
    for (const { properties, homeownerId } of followUps()) {
      expect(properties).toMatchObject({
        final_price: currentPrice(prices, 4) / 100,
        one_home_price: prices[0]!.priceCents / 100,
        saved: (prices[0]!.priceCents - currentPrice(prices, 4)) / 100,
        share_link: 'http://localhost:3000/signup?via=link',
      })
      expect(JSON.stringify(properties)).not.toContain(homeownerId)
      expect(previewEmail(METRICS.jobCompleted, properties)!.html).toContain(
        `so you saved $${properties.saved}`,
      )
    }
  })
  it('leaves savings out when there were none', async () => {
    db.update(s.dealPrice).set({ priceCents: 18900 }).where(eq(s.dealPrice.dealId, d.id)).run()
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    finish()
    const { properties } = followUps()[0]!
    expect(properties.saved).toBeNull()
    expect(previewEmail(METRICS.jobCompleted, properties)!.html).not.toMatch(/saved|less than/)
  })
  it('emails only people who asked for booking emails', async () => {
    await simulateNeighbors(db, demoGateway(db), site, d.id)
    const [quiet] = activeJoins(db, d.id)
    db.update(s.dealJoin).set({ wantsUpdates: false }).where(eq(s.dealJoin.id, quiet!.id)).run()
    finish()
    const emailed = followUps()
      .filter((e) => previewEmail(METRICS.jobCompleted, e.properties))
      .map((e) => e.homeownerId)
    expect(emailed).toHaveLength(3)
    expect(emailed).not.toContain(quiet!.homeownerId)
  })
})
