import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import {
  CONFIRM,
  METRICS,
  OptedOut,
  SUBSCRIBE,
  UNSUBSCRIBE,
  type MessagingGateway,
} from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { confirmEmails } from './consent'
import { publishDeal, type Deal } from './deals'
import { alertStatus, startAlerts, stopAlerts } from './homeowners'
import { planningDate, type Business } from './insights'
import { joinDeal } from './joins'
import { drainOutbox } from './outbox'
import { locate, type Place } from './places'
import { syncEngagement } from './sync'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  PAT = 'pat',
  DAY = 86_400_000
let db: Db,
  shop: Business,
  d: Deal,
  place: Place,
  sent: { metric: string; ok: unknown }[],
  calls: string[],
  optedOut: Set<string>,
  confirmed: Map<string, Date>,
  gateway: MessagingGateway

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
  place = (await locate(db, '9002 Sherbrook Street'))!
  db.insert(s.homeowner)
    .values({
      id: PAT,
      name: 'Pat Lee',
      email: 'pat@example.com',
      address: place.matchedAddress,
      lat: place.lat,
      lon: place.lon,
      areaId: SHERBROOK,
      signupSource: 'link',
      alertsOn: true,
    })
    .run()
  db.insert(s.homeownerService).values({ homeownerId: PAT, service: 'gutter-cleaning' }).run()
  const serviceDate = planningDate(db, shop.id)
  d = await publishDeal(db, estimateProvider, site, shop, {
    areaId: SHERBROOK,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 1,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
  })
  sent = []
  calls = []
  optedOut = new Set()
  confirmed = new Map()
  gateway = {
    ...demoGateway(db),
    send: async (e) => {
      if (e.person.id === PAT) sent.push({ metric: e.metric, ok: e.properties.email_ok })
    },
    subscribe: async () => {
      calls.push('subscribe')
    },
    unsubscribe: async () => {
      calls.push('unsubscribe')
    },
    askToConfirm: async () => {
      calls.push('confirm')
    },
    readConsent: async () => ({ optedOut, confirmed }),
  }
})

const pat = () => db.select().from(s.homeowner).where(eq(s.homeowner.id, PAT)).get()!
/** What anyone who knows the address could type into the public form. */
const strangerJoins = (over = {}, now = new Date()) =>
  joinDeal(
    db,
    site,
    d.id,
    {
      name: 'Pat Lee',
      email: 'pat@example.com',
      address: '9002 Sherbrook Street',
      place,
      wantsAlerts: true,
      wantsUpdates: true,
      ...over,
    },
    'link',
    now,
  )
const queued = () =>
  db
    .select()
    .from(s.outbox)
    .where(eq(s.outbox.homeownerId, PAT))
    .all()
    .map((e) => e.metric)
const sync = (now = new Date()) => syncEngagement(db, gateway, estimateProvider, now)

describe('someone who stopped all emails', () => {
  it('is not turned back on when the public form is filled in with their address', async () => {
    stopAlerts(db, PAT)
    expect(strangerJoins()).toMatchObject({ ok: true, willEmail: false, mustConfirm: true })
    expect(pat()).toMatchObject({ alertsOn: false, emailsStopped: true })
    expect(queued()).not.toContain(SUBSCRIBE)
    await drainOutbox(db, gateway)
    expect(calls).toEqual(['unsubscribe', 'confirm'])
    expect(sent).toEqual([{ metric: METRICS.dealJoined, ok: false }])
  })
  it('gets booking emails and alerts again only after confirming from their inbox', async () => {
    const start = new Date()
    stopAlerts(db, PAT, start)
    strangerJoins({}, start)
    confirmed.set(PAT, new Date(start.getTime() - DAY))
    await sync(start)
    expect(pat().emailsStopped).toBe(true)
    confirmed.set(PAT, new Date(start.getTime() + 60_000))
    await sync(new Date(start.getTime() + 120_000))
    expect(pat()).toMatchObject({ alertsOn: true, emailsStopped: false, confirmAskedAt: null })
    expect(db.select().from(s.consent).where(eq(s.consent.homeownerId, PAT)).all().at(-1)).toMatchObject({
      granted: true,
      source: 'confirm-email',
    })
  })
  it('turns on only what was asked for', () => {
    stopAlerts(db, PAT)
    strangerJoins({ wantsAlerts: false })
    confirmEmails(db, PAT)
    expect(pat()).toMatchObject({ alertsOn: false, emailsStopped: false })
  })
  it('is asked at most once a day, however often the form is sent', () => {
    const now = new Date()
    const asks = () => queued().filter((m) => m === CONFIRM).length
    stopAlerts(db, PAT, now)
    startAlerts(db, PAT, now)
    strangerJoins({}, now)
    startAlerts(db, PAT, new Date(now.getTime() + DAY / 2))
    expect(asks()).toBe(1)
    startAlerts(db, PAT, new Date(now.getTime() + DAY + 1))
    expect(asks()).toBe(2)
  })
  it('must confirm from the preferences page too, because an account does not prove who owns the inbox', () => {
    stopAlerts(db, PAT)
    expect(alertStatus(pat())).toBe('off')
    startAlerts(db, PAT)
    expect([alertStatus(pat()), queued().includes(SUBSCRIBE)]).toEqual(['confirming', false])
  })
  it('still has the stop passed on to Klaviyo when a confirmation is asked for right after', () => {
    stopAlerts(db, PAT)
    startAlerts(db, PAT)
    expect(queued().filter((m) => m === UNSUBSCRIBE || m === CONFIRM)).toEqual([UNSUBSCRIBE, CONFIRM])
  })
  it('cannot be confirmed by accident when nobody asked', () => {
    stopAlerts(db, PAT)
    confirmEmails(db, PAT)
    expect(pat().emailsStopped).toBe(true)
  })
})

describe('someone who unsubscribed in Klaviyo', () => {
  it('is stopped even if they only ever agreed to booking emails', async () => {
    db.update(s.homeowner).set({ alertsOn: false }).where(eq(s.homeowner.id, PAT)).run()
    optedOut.add(PAT)
    await sync()
    expect(pat().emailsStopped).toBe(true)
  })
  it('is caught at the last moment, before we have read their choice back', async () => {
    strangerJoins()
    await drainOutbox(db, {
      ...gateway,
      subscribe: async () => {
        throw new OptedOut()
      },
    })
    expect(pat()).toMatchObject({ alertsOn: false, emailsStopped: true, confirmAlerts: true })
    expect(calls).toEqual(['confirm'])
    expect(sent.filter((e) => e.ok !== false)).toEqual([])
  })
})
