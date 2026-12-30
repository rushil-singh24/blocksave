import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/domain/dates'
import type { KlaviyoClient } from '@/integrations/klaviyo/client'
import { klaviyoGateway } from '@/integrations/klaviyo/gateway'
import { METRICS, SUBSCRIBE } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { publishDeal, type Deal } from './deals'
import { planningDate } from './insights'
import { ALERT_CONSENT, joinDeal, UPDATES_CONSENT } from './joins'
import { drainOutbox, enqueue } from './outbox'
import { remindLookers } from './reminders'
import { recordVisit } from './visits'

/** The real Klaviyo gateway, with only the network replaced. */
const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003',
  HOUR = 3_600_000
let db: Db, d: Deal, network: 'up' | 'down' | 'answer lost'
/** Klaviyo keeps one event per unique id, so a Set stands in for the account. */
let account: Set<string>, requests: string[], subscribed: string[]

const lost = () => Object.assign(new Error('socket hang up'), { isAxiosError: true })
const client = {
  events: {
    createEvent: vi.fn(async (body: { data: { attributes: { uniqueId: string } } }) => {
      requests.push(body.data.attributes.uniqueId)
      if (network === 'down') throw lost()
      account.add(body.data.attributes.uniqueId)
      if (network === 'answer lost') throw lost()
    }),
  },
  profiles: {
    getProfiles: async () => {
      if (network === 'down') throw lost()
      return { body: { data: [] } }
    },
    createOrUpdateProfile: async () => {
      if (network === 'down') throw lost()
    },
    bulkSubscribeProfiles: async (body: {
      data: { attributes: { profiles: { data: { attributes: { email: string } }[] } } }
    }) => {
      subscribed.push(body.data.attributes.profiles.data[0]!.attributes.email)
    },
  },
  lists: {
    getLists: async () => {
      if (network === 'down') throw lost()
      return { body: { data: [{ id: 'L1' }] } }
    },
  },
} as unknown as KlaviyoClient
const send = (allowlist: string[], hoursLater = 0) =>
  drainOutbox(db, klaviyoGateway(client, allowlist), () => new Date(Date.now() + hoursLater * HOUR))
const rows = (homeownerId: string) =>
  db.select().from(s.outbox).where(eq(s.outbox.homeownerId, homeownerId)).all()

/** A real person, not simulated, who ticks both boxes. */
function join(
  email = 'pat@example.org',
  ticked = { wantsUpdates: true, wantsAlerts: true },
  now = new Date(),
) {
  const place = db.select().from(s.area).where(eq(s.area.id, SHERBROOK)).get()!
  const result = joinDeal(
    db,
    site,
    d.id,
    {
      name: 'Pat Lee',
      email,
      address: `${email} way`,
      ...ticked,
      place: { matchedAddress: `${email} way`, areaId: place.id, lat: place.lat, lon: place.lon },
    },
    'link',
    now,
  )
  if (!result.ok) throw new Error(result.reason)
  return result
}

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  const shop = db.select().from(s.business).get()!
  const serviceDate = planningDate(db, shop.id)
  d = await publishDeal(db, estimateProvider, site, shop, {
    areaId: SHERBROOK,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 3,
    maxHomes: 8,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
  })
  ;[network, account, requests, subscribed] = ['up', new Set(), [], []]
})

describe('when Klaviyo cannot be reached', () => {
  it('still takes the join, then subscribes and sends each event once it is back', async () => {
    network = 'down'
    const { homeownerId, joinId } = join()
    expect(await send(['pat@example.org'])).toMatchObject({ sent: 0, failed: 0, blocked: 0 })
    expect([account.size, subscribed]).toEqual([0, []])
    expect(rows(homeownerId).every((r) => r.status === 'pending')).toBe(true)
    network = 'up'
    await send(['pat@example.org'], 0.5)
    await send(['pat@example.org'], 0.9)
    expect(subscribed).toEqual(['pat@example.org'])
    expect(requests.filter((id) => id === `deal-joined:${joinId}`)).toHaveLength(1)
    // The last alerts are for people who were not first in line.
    await send(['pat@example.org'], 25)
    expect(
      db
        .select()
        .from(s.outbox)
        .all()
        .filter((r) => r.status !== 'sent'),
    ).toEqual([])
  })
})

describe('the same event twice', () => {
  it('is stored once, and a retry after a lost answer reuses the same id', async () => {
    recordVisit(db, { dealId: d.id, channel: 'email', visitorId: 'dev', homeownerId: 'demo-homeowner-dev' })
    remindLookers(db, site, d.id, new Date())
    const [reminder] = rows('demo-homeowner-dev').filter((r) => r.metric === METRICS.closingSoon)
    enqueue(db, [
      {
        id: reminder!.id,
        metric: METRICS.closingSoon,
        homeownerId: reminder!.homeownerId,
        dealId: d.id,
        properties: {},
      },
    ])
    expect(rows('demo-homeowner-dev').filter((r) => r.metric === METRICS.closingSoon)).toEqual([reminder])
    network = 'answer lost'
    await send([])
    network = 'up'
    await send([], 1)
    await send([], 2)
    expect(requests.filter((id) => id === reminder!.id)).toHaveLength(2)
    expect([...account].filter((id) => id === reminder!.id)).toHaveLength(1)
  })
})

describe('an address that is not approved', () => {
  it('is booked, but Klaviyo never hears about that person', async () => {
    const { homeownerId, joinId } = join('stranger@example.net')
    expect((await send(['pat@example.org'])).blocked).toBeGreaterThan(0)
    expect(
      rows(homeownerId)
        .map((r) => [r.metric, r.status])
        .sort(),
    ).toEqual([
      [METRICS.dealJoined, 'blocked'],
      [SUBSCRIBE, 'blocked'],
    ])
    await send(['pat@example.org'], 48)
    expect(requests).not.toContain(`deal-joined:${joinId}`)
    expect(subscribed).toEqual([])
  })
})

describe('consent', () => {
  const given = (homeownerId: string) =>
    db
      .select()
      .from(s.consent)
      .where(eq(s.consent.homeownerId, homeownerId))
      .all()
      .map(({ granted, textVersion, source, createdAt }) => ({ granted, textVersion, source, createdAt }))
  it('stores the wording version, source and time of each ticked box', () => {
    const now = new Date()
    expect(given(join('both@example.org', undefined, now).homeownerId)).toEqual(
      [ALERT_CONSENT, UPDATES_CONSENT].map(({ version }) => ({
        granted: true,
        textVersion: version,
        source: 'join:link',
        createdAt: now,
      })),
    )
  })
  it('asks for nothing and emails nothing when no box is ticked', async () => {
    const { homeownerId, willEmail } = join('quiet@example.org', { wantsUpdates: false, wantsAlerts: false })
    expect([given(homeownerId), willEmail]).toEqual([[], false])
    await send(['quiet@example.org'])
    expect(subscribed).toEqual([])
    expect(rows(homeownerId).map((r) => [r.metric, r.properties.email_ok])).toEqual([
      [METRICS.dealJoined, false],
    ])
  })
  it('names the reminder, booking updates and the follow-up in the text people agree to', () => {
    expect(ALERT_CONSENT.text).toMatch(/alerts.*reminder.*updates on blocks I join.*stop at any time/)
    expect(UPDATES_CONSENT.text).toMatch(/follow-up when the work is done.*stop at any time/)
  })
})
