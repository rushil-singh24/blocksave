/**
 * Synthetic demo data. Names and positions are invented, every record is marked simulated,
 * and nobody here has an email address, so nobody here can be emailed.
 */
import { eq } from 'drizzle-orm'
import { hashPassword } from 'better-auth/crypto'
import { addDays, localDate, localTime } from '@/domain/dates'
import type { Shape } from '@/domain/geo'
import { priceTable } from '@/domain/pricing'
import { METRICS, RetryLater, type Metric, type MessagingGateway } from '@/integrations/messaging/types'
import { demoGateway } from '@/integrations/messaging/demo'
import { estimateProvider } from '@/integrations/routing/provider'
import areas from '../../../fixtures/areas.json'
import type { Db } from '../db/client'
import * as s from '../db/schema'
import { personFor } from '../services/outbox'
import { planningDate } from '../services/insights'
import { normalizeAddress, roundTrip } from '../services/places'
import { syncEngagement } from '../services/sync'
import { seedPastWork } from './past-work'
import { pointInside, randomFrom } from './random'

export const DEMO_PASSWORD = 'demo-password'
export const DEMO_USERS = {
  maria: { id: 'demo-maria', name: 'Maria Alvarez', email: 'maria@demo.test', role: 'business' as const },
  dev: { id: 'demo-dev', name: 'Dev Raman', email: 'dev@demo.test', role: 'homeowner' as const },
}
const SERVICE = 'gutter-cleaning'
const SHERBROOK = '420031408003'

/** Past deals per area: how many days ago, how many alerted people engaged and joined, and flyers. */
const STORY: {
  areaId: string
  people: number
  past: { daysAgo: number; engaged: number; joined: number; flyers?: number; scans?: number }[]
}[] = [
  {
    areaId: '420031403003',
    people: 14,
    past: [
      { daysAgo: 55, engaged: 8, joined: 5 },
      { daysAgo: 27, engaged: 8, joined: 5 },
    ],
  },
  { areaId: SHERBROOK, people: 13, past: [{ daysAgo: 34, engaged: 5, joined: 3, flyers: 100, scans: 7 }] },
  { areaId: '420031517003', people: 9, past: [{ daysAgo: 41, engaged: 4, joined: 2 }] },
  {
    areaId: '420030703001',
    people: 8,
    past: [
      { daysAgo: 29, engaged: 1, joined: 0 },
      { daysAgo: 20, engaged: 1, joined: 1 },
      { daysAgo: 12, engaged: 0, joined: 0 },
    ],
  },
  { areaId: '420031412003', people: 7, past: [{ daysAgo: 34, engaged: 1, joined: 0 }] },
  {
    areaId: '420031918001',
    people: 6,
    past: [{ daysAgo: 30, engaged: 1, joined: 0, flyers: 100, scans: 4 }],
  },
  { areaId: '420032023003', people: 2, past: [] },
  { areaId: '420031106002', people: 1, past: [] },
]

const FIRST = [
  'Ana',
  'Ben',
  'Carla',
  'Dmitri',
  'Elena',
  'Femi',
  'Grace',
  'Hugo',
  'Imani',
  'Jonas',
  'Keiko',
  'Leo',
  'Mina',
  'Noor',
  'Omar',
  'Paula',
  'Quinn',
  'Rosa',
  'Sam',
  'Tess',
  'Uma',
  'Victor',
  'Wen',
  'Yusuf',
  'Zoe',
]
const LAST = [
  'Abbott',
  'Brandt',
  'Castillo',
  'Dorsey',
  'Egan',
  'Farouk',
  'Greer',
  'Hale',
  'Ibarra',
  'Jansen',
  'Kowal',
  'Lindgren',
]

export function clearDatabase(db: Db) {
  db.transaction((tx) => {
    for (const table of [
      s.rankSnapshot,
      s.syncCursor,
      s.engagement,
      s.outbox,
      s.visit,
      s.flyerBatch,
      s.dealAlert,
      s.job,
      s.dealJoin,
      s.dealPrice,
      s.deal,
      s.consent,
      s.homeownerService,
      s.homeowner,
      s.business,
      s.driveTimeCache,
      s.geocodeCache,
      s.area,
      s.session,
      s.account,
      s.verification,
      s.user,
    ])
      tx.delete(table).run()
  })
}

/** With a live gateway, the past activity goes to Klaviyo first and is then read back from there. */
export async function seedDemo(
  db: Db,
  now = new Date(),
  gateway: MessagingGateway = demoGateway(db),
  report: (line: string) => void = () => {},
) {
  const random = randomFrom(20270117)
  const password = await hashPassword(DEMO_PASSWORD)
  const old = new Date(now.getTime() - 90 * 86_400_000)

  db.insert(s.area)
    .values(
      areas.map((a) => ({
        id: a.id,
        label: a.label,
        homes: a.homes,
        lat: a.lat,
        lon: a.lon,
        hopMinutes: a.hopMinutes,
        boundary: a.boundary,
      })),
    )
    .run()
  for (const u of Object.values(DEMO_USERS)) {
    db.insert(s.user)
      .values({ ...u, emailVerified: true })
      .run()
    db.insert(s.account)
      .values({
        id: `account-${u.id}`,
        accountId: u.id,
        providerId: 'credential',
        userId: u.id,
        password,
        updatedAt: now,
      })
      .run()
  }

  const shop = db
    .insert(s.business)
    .values({
      id: 'demo-business',
      ownerId: DEMO_USERS.maria.id,
      name: 'Three Rivers Gutter Co.',
      service: SERVICE,
      basePriceCents: 18900,
      lowestPriceCents: 10900,
      minutesPerJob: 40,
      setupMinutesSaved: 5,
      crewCostPerHourCents: 13000,
      baseAddress: 'Simulated shop near Crafton',
      baseLat: 40.432,
      baseLon: -80.068,
      serviceZip: '15217',
      serviceRadiusMiles: 9,
      homesPerDay: 8,
      isSimulated: true,
    })
    .returning()
    .get()

  // Addresses anyone can type in the demo. They work offline and belong to nobody.
  for (const a of areas) {
    const street = a.label.split(',')[0]!
    for (const number of [9001, 9002, 9003]) {
      const matchedAddress = `${number} Demo House, ${street}, Pittsburgh, PA`
      const place = { matchedAddress, areaId: a.id, ...pointInside(a.boundary as Shape, random) }
      db.insert(s.geocodeCache)
        .values([
          { query: normalizeAddress(`${number} ${street}`), ...place },
          { query: normalizeAddress(`${number} ${street}, Pittsburgh, PA`), ...place },
        ])
        .run()
    }
  }

  let n = 0
  for (const { areaId, people, past } of STORY) {
    const place = areas.find((a) => a.id === areaId)!
    const street = place.label.split(',')[0]!
    const neighbors = Array.from({ length: people }, (_, i) => {
      const isDev = areaId === SHERBROOK && i === people - 1
      const at = pointInside(place.boundary as Shape, random)
      n++
      return db
        .insert(s.homeowner)
        .values({
          id: isDev ? 'demo-homeowner-dev' : `demo-homeowner-${n}`,
          userId: isDev ? DEMO_USERS.dev.id : null,
          name: isDev
            ? DEMO_USERS.dev.name
            : `${FIRST[(n * 7) % FIRST.length]} ${LAST[(n * 5) % LAST.length]}`,
          address: `${100 + i * 4} Simulated House, ${street}, Pittsburgh, PA`,
          ...at,
          areaId,
          signupSource: i % 4 === 0 ? 'flyer' : 'link',
          alertsOn: true,
          isSimulated: true,
          createdAt: old,
        })
        .returning()
        .get()
    })
    db.insert(s.homeownerService)
      .values(neighbors.map((p) => ({ homeownerId: p.id, service: SERVICE })))
      .run()
    db.insert(s.consent)
      .values(
        neighbors.map((p) => ({
          homeownerId: p.id,
          granted: true,
          textVersion: 'simulated',
          source: 'seed',
          createdAt: old,
        })),
      )
      .run()

    const drive = await roundTrip(db, estimateProvider, { lat: shop.baseLat, lon: shop.baseLon }, place)
    for (const [i, event] of past.entries()) {
      const sent = new Date(now.getTime() - event.daysAgo * 86_400_000)
      const serviceDate = addDays(localDate(sent), 9)
      const filled = event.joined >= 3
      const dealId = `demo-deal-${areaId}-${i}`
      db.insert(s.deal)
        .values({
          id: dealId,
          slug: `past-${areaId.slice(-6)}-${i}`,
          businessId: shop.id,
          areaId,
          state: filled ? 'completed' : 'not_filled',
          serviceDate,
          windowStart: '09:00',
          windowEnd: '16:00',
          minHomes: 3,
          maxHomes: 8,
          cutoffAt: localTime(addDays(serviceDate, -2), '20:00'),
          customerShare: 0.7,
          roundTripMinutes: drive.minutes,
          peakHomes: event.joined,
          publishedAt: sent,
          isSimulated: true,
          createdAt: sent,
        })
        .run()
      db.insert(s.dealPrice)
        .values(
          priceTable(8, {
            ...shop,
            customerShare: 0.7,
            roundTripMinutes: drive.minutes,
            hopMinutes: place.hopMinutes,
          }).map((p) => ({ dealId, ...p })),
        )
        .run()
      db.insert(s.flyerBatch)
        .values({ code: `demo${areaId.slice(-6)}${i}`, dealId, areaId, handedOut: event.flyers ?? 0 })
        .run()
      db.insert(s.dealAlert)
        .values(neighbors.map((p) => ({ dealId, homeownerId: p.id, createdAt: sent })))
        .run()

      const log = (metric: string, homeownerId: string, hours: number, source: string) => {
        const at = new Date(sent.getTime() + hours * 3_600_000)
        db.insert(s.outbox)
          .values({
            id: `seed:${metric}:${dealId}:${homeownerId}`,
            metric,
            homeownerId,
            dealId,
            properties: { source, is_simulated: true, area_id: areaId, area_label: place.label },
            occurredAt: at,
            nextAttemptAt: at,
            sentAt: at,
            status: 'sent',
            attempts: 1,
          })
          .run()
      }
      for (const [k, p] of neighbors.entries()) {
        log(METRICS.crewNearby, p.id, 0, 'email')
        // The same few people respond each time, so others drift into alert fatigue, as in real life.
        if (k >= event.engaged) continue
        const at = new Date(sent.getTime() + (3 + k) * 3_600_000)
        db.insert(s.visit)
          .values({
            dealId,
            areaId,
            channel: 'email',
            visitorId: `seed-${p.id}`,
            homeownerId: p.id,
            createdAt: at,
          })
          .run()
        log(METRICS.dealViewed, p.id, 3 + k, 'email')
        if (k >= event.joined) continue
        db.insert(s.dealJoin)
          .values({
            dealId,
            homeownerId: p.id,
            homeKey: normalizeAddress(p.address),
            name: p.name,
            address: p.address,
            lat: p.lat,
            lon: p.lon,
            wantsUpdates: true,
            channel: 'email',
            servedAt: filled ? localTime(serviceDate, '16:00') : null,
            createdAt: at,
          })
          .run()
        log(METRICS.dealJoined, p.id, 4 + k, 'email')
      }
      for (let k = 0; k < (event.scans ?? 0); k++) {
        db.insert(s.visit)
          .values({
            dealId,
            areaId,
            channel: 'flyer',
            visitorId: `seed-scan-${k}`,
            createdAt: new Date(sent.getTime() + (20 + k) * 3_600_000),
          })
          .run()
      }
    }
  }
  // Maria's reason to be on Sherbrook Street: a customer who phoned her, outside BlockSave.
  const sherbrook = areas.find((a) => a.id === SHERBROOK)!
  db.insert(s.job)
    .values({
      id: 'demo-job',
      businessId: shop.id,
      customerName: 'Joan Whitfield',
      address: `80 Simulated House, ${sherbrook.label.split(',')[0]}, Pittsburgh, PA`,
      ...pointInside(sherbrook.boundary as Shape, random),
      areaId: SHERBROOK,
      serviceDate: planningDate(db, shop.id, now),
      windowStart: '09:00',
      windowEnd: '11:00',
      isSimulated: true,
      createdAt: now,
    })
    .run()
  await seedPastWork(db, shop, now)
  if (gateway.mode === 'live') await sendHistory(db, gateway, report)
  await syncEngagement(db, gateway, estimateProvider, now)
  // The first import is the starting point, not a change to explain.
  db.delete(s.rankSnapshot).run()
  return { homeowners: n, areas: areas.length }
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** One dropped connection should not end the whole seed. */
async function patiently<T>(request: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request()
    } catch (error) {
      if (!(error instanceof RetryLater) || attempt === 4) throw error
      await pause(error.afterMs ?? attempt * 1_000)
    }
  }
}

/** Event ids are fixed, so seeding again adds nothing to Klaviyo. Returns once Klaviyo can read everything back. */
async function sendHistory(db: Db, gateway: MessagingGateway, report: (line: string) => void) {
  const rows = db
    .select({ event: s.outbox, person: s.homeowner })
    .from(s.outbox)
    .innerJoin(s.homeowner, eq(s.homeowner.id, s.outbox.homeownerId))
    .all()
  for (let i = 0; i < rows.length; i += 20) {
    await Promise.all(
      rows.slice(i, i + 20).map(({ event: e, person }) =>
        patiently(() =>
          gateway.send({
            id: e.id,
            metric: e.metric as Metric,
            person: personFor(db, person),
            dealId: e.dealId,
            properties: e.properties,
            occurredAt: e.occurredAt,
          }),
        ),
      ),
    )
  }
  report(`Sent ${rows.length} past events.`)
  const deadline = Date.now() + 60_000
  for (;;) {
    const [events, { fatigued }] = await Promise.all([
      patiently(() => gateway.readEngagement(new Date(0))),
      patiently(() => gateway.readSegments()),
    ])
    const arrived = new Set(events.map((e) => e.id))
    const waiting = rows.filter((r) => !arrived.has(r.event.id)).length
    if (!waiting && fatigued.size) return report('Klaviyo has all of them, and its segments are ready.')
    if (Date.now() > deadline)
      throw new Error(
        `Klaviyo is still processing (${waiting} events and ${fatigued.size ? 'no' : 'one or more'} segments to go). Run this again in a few minutes. Nothing will be duplicated.`,
      )
    await pause(3_000)
  }
}
