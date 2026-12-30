import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { demoGateway } from '@/integrations/messaging/demo'
import {
  METRICS,
  NotAllowed,
  RetryLater,
  SUBSCRIBE,
  UNSUBSCRIBE,
  type MessagingGateway,
} from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { activeJoins, publishDeal } from './deals'
import {
  alertStatus,
  blocksFor,
  createHomeowner,
  joinByLink,
  leaveBlock,
  pauseAlerts,
  pauseInput,
  servicesFor,
  servicesInput,
  setServices,
  signupInput,
  startAlerts,
  stopAlerts,
  type NewHome,
} from './homeowners'
import { planningDate, type Business } from './insights'
import { ALERT_CONSENT, joinDeal } from './joins'
import { joinToken, linkToken } from './links'
import { confirmEmails } from './consent'
import { eligibleHomeowners } from './matching'
import { drainOutbox } from './outbox'
import { locate } from './places'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const SHERBROOK = '420031408003'
const DEV = 'demo-homeowner-dev'
let db: Db, shop: Business, home: NewHome

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  shop = db.select().from(s.business).get()!
  home = {
    name: 'Pat Lee',
    email: 'pat@example.com',
    address: '9002 Sherbrook Street',
    services: ['gutter-cleaning', 'lawn-care'],
    wantsAlerts: true,
    place: (await locate(db, '9002 Sherbrook Street'))!,
  }
})

const person = (id = DEV) => db.select().from(s.homeowner).where(eq(s.homeowner.id, id)).get()!
const create = (over: Partial<NewHome> = {}) =>
  createHomeowner(db, { ...home, ...over }, { passwordHash: 'hash' })
const created = (over: Partial<NewHome> = {}) => {
  const result = create(over)
  if (!result.ok) throw new Error(result.reason)
  return person(result.homeownerId)
}
const choices = (homeownerId: string) =>
  db
    .select()
    .from(s.outbox)
    .where(eq(s.outbox.homeownerId, homeownerId))
    .all()
    .filter((e) => [SUBSCRIBE, UNSUBSCRIBE].includes(e.metric))
const history = (homeownerId: string) =>
  db
    .select()
    .from(s.consent)
    .where(eq(s.consent.homeownerId, homeownerId))
    .all()
    .map(({ granted, textVersion, source }) => ({ granted, textVersion, source }))
const counts = () =>
  [s.user, s.account, s.homeowner, s.homeownerService, s.consent, s.outbox].map(
    (t) => db.select().from(t).all().length,
  )
const publish = (areaId = SHERBROOK) => {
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
  })
}

describe('signing up', () => {
  it('saves the account, home, services and consent, and asks Klaviyo to subscribe', () => {
    const pat = created()
    expect(pat).toMatchObject({ areaId: SHERBROOK, alertsOn: true, isSimulated: false })
    expect(db.select().from(s.user).where(eq(s.user.id, pat.userId!)).get()).toMatchObject({
      role: 'homeowner',
      email: 'pat@example.com',
      emailVerified: false,
    })
    expect(servicesFor(db, pat.id).sort()).toEqual(['gutter-cleaning', 'lawn-care'])
    expect(history(pat.id)).toEqual([{ granted: true, textVersion: ALERT_CONSENT.version, source: 'signup' }])
    expect(choices(pat.id).map((c) => c.metric)).toEqual([SUBSCRIBE])
    expect(JSON.stringify(choices(pat.id)[0]!.properties)).not.toContain('Sherbrook')
  })
  it('allows an account without consent, which gets no alerts', () => {
    const pat = created({ wantsAlerts: false })
    expect([alertStatus(pat), history(pat.id), choices(pat.id)]).toEqual(['off', [], []])
    expect(eligibleHomeowners(db, shop.service, planningDate(db, shop.id)).map((p) => p.id)).not.toContain(
      pat.id,
    )
  })
  it('refuses an email that already joined a block, and changes nothing about that person', async () => {
    const d = await publish()
    joinDeal(db, site, d.id, { ...home, name: 'Real Pat', wantsUpdates: true, wantsAlerts: false }, 'link')
    const before = counts()
    expect(create()).toEqual({ ok: false, reason: 'email_in_use' })
    expect(createHomeowner(db, home, { userId: 'demo-maria' })).toEqual({ ok: false, reason: 'email_in_use' })
    expect(counts()).toEqual(before)
    expect(db.select().from(s.homeowner).where(eq(s.homeowner.email, home.email)).get()).toMatchObject({
      name: 'Real Pat',
      userId: null,
      alertsOn: false,
    })
  })
  it('refuses the email of an existing account, including the demo ones', () => {
    for (const email of ['maria@demo.test', 'dev@demo.test']) expect(create({ email }).ok).toBe(false)
  })
  it('marks reserved .test emails as simulated, so they never reach Klaviyo as a real address', () => {
    expect(created({ email: 'someone@demo.test' }).isSimulated).toBe(true)
  })
  it('leaves nothing behind when a later step fails', () => {
    const before = counts()
    expect(() => create({ place: { ...home.place, areaId: 'nowhere' } })).toThrow()
    expect(() => create({ services: ['lawn-care', 'lawn-care'] })).toThrow()
    expect(counts()).toEqual(before)
  })
  it('checks what was typed', () => {
    const typed = {
      name: 'Pat',
      email: 'PAT@Example.com',
      address: '9002 Sherbrook Street',
      password: 'long-enough-1',
      services: ['lawn-care'],
      wantsAlerts: false,
    }
    expect(signupInput.parse(typed).email).toBe('pat@example.com')
    for (const bad of [
      { password: 'short' },
      { services: [] },
      { services: ['roof-magic'] },
      { email: 'pat' },
      { address: '' },
      { name: ' ' },
    ])
      expect(signupInput.safeParse({ ...typed, ...bad }).success).toBe(false)
    expect(servicesInput.safeParse(['gutter-cleaning']).success).toBe(true)
    expect(['14', '30', '90', '15', '', 'x'].map((d) => pauseInput.safeParse(d).success)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ])
  })
})

describe('the homeowner’s blocks', () => {
  it('shows open blocks nearby for the services they want, then moves a joined one', async () => {
    const pat = created()
    const here = await publish()
    await publish('420031517003')
    expect(blocksFor(db, pat).nearby.map((b) => b.deal.id)).toEqual([here.id])
    expect(blocksFor(db, pat, new Date(here.cutoffAt.getTime() + 1)).nearby).toEqual([])
    setServices(db, pat.id, ['lawn-care'])
    expect(blocksFor(db, pat).nearby).toEqual([])
    setServices(db, pat.id, ['gutter-cleaning'])
    joinDeal(db, site, here.id, { homeownerId: pat.id }, 'email')
    const { nearby, joined } = blocksFor(db, pat)
    expect(nearby).toEqual([])
    expect(joined).toMatchObject([
      { homes: 1, spots: 7, canLeave: true, label: expect.stringContaining('Sherbrook') },
    ])
  })
  it('lets someone leave only their own join, and only while the block is open', async () => {
    const pat = created()
    const d = await publish()
    const join = joinDeal(db, site, d.id, { homeownerId: DEV }, 'email')
    if (!join.ok) throw new Error(join.reason)
    expect(leaveBlock(db, pat.id, join.joinId)).toBe(false)
    expect(leaveBlock(db, DEV, join.joinId, new Date(d.cutoffAt.getTime() + 1))).toBe(false)
    expect(activeJoins(db, d.id)).toHaveLength(1)
    expect(leaveBlock(db, DEV, join.joinId)).toBe(true)
    expect(leaveBlock(db, DEV, join.joinId)).toBe(false)
    expect(blocksFor(db, person()).nearby).toHaveLength(1)
  })
  it('opens a booking only from its own signed link', async () => {
    const d = await publish(),
      elsewhere = await publish('420031517003')
    const join = joinDeal(db, site, d.id, { ...home, wantsUpdates: false, wantsAlerts: false }, 'link')
    if (!join.ok) throw new Error(join.reason)
    const secret = site.authSecret,
      j = joinToken(secret, d.id, join.joinId),
      h = linkToken(secret, d.id, join.homeownerId)
    expect(joinByLink(db, secret, d.id, { j })?.id).toBe(join.joinId)
    expect(joinByLink(db, secret, d.id, { h })?.id).toBe(join.joinId)
    // Each kind of link works only as itself, unaltered, and on its own block.
    for (const bad of [
      {},
      { h: j },
      { j: h },
      { j: join.joinId },
      { j: `${j}x` },
      { j: `${DEV}.${j.split('.')[1]}` },
      { h: linkToken(secret, d.id, DEV) },
    ])
      expect(joinByLink(db, secret, d.id, bad)).toBeUndefined()
    expect(joinByLink(db, secret, elsewhere.id, { j })).toBeUndefined()
    expect(leaveBlock(db, join.homeownerId, join.joinId)).toBe(true)
    expect(joinByLink(db, secret, d.id, { j })).toBeUndefined()
  })
  it('promises booking emails only to someone who agreed to email', async () => {
    const pat = created({ wantsAlerts: false })
    const d = await publish()
    expect(joinDeal(db, site, d.id, { homeownerId: pat.id }, 'email')).toMatchObject({
      ok: true,
      willEmail: false,
    })
    expect(joinDeal(db, site, d.id, { homeownerId: DEV }, 'email')).toMatchObject({
      ok: true,
      willEmail: true,
    })
  })
})

describe('email preferences', () => {
  it('pauses and resumes without changing consent', () => {
    const before = history(DEV)
    pauseAlerts(db, DEV, 14)
    expect(alertStatus(person())).toBe('paused')
    expect(alertStatus(person(), new Date(Date.now() + 15 * 86_400_000))).toBe('on')
    pauseAlerts(db, DEV, null)
    expect([alertStatus(person()), history(DEV)]).toEqual(['on', before])
  })
  it('records each stop once, and starts again only when the inbox confirms', () => {
    pauseAlerts(db, DEV, 90)
    stopAlerts(db, DEV)
    stopAlerts(db, DEV)
    expect(alertStatus(person())).toBe('off')
    pauseAlerts(db, DEV, 14)
    expect(person().pausedUntil).toBeNull()
    startAlerts(db, DEV)
    startAlerts(db, DEV)
    expect(alertStatus(person())).toBe('confirming')
    confirmEmails(db, DEV)
    expect(alertStatus(person())).toBe('on')
    expect(history(DEV).slice(1)).toEqual([
      { granted: false, textVersion: 'stop-button', source: 'preferences' },
      { granted: true, textVersion: ALERT_CONSENT.version, source: 'confirm-email' },
    ])
  })
  it('drops an alert that was still waiting when the person said stop', async () => {
    const d = await publish()
    const alert = () =>
      db
        .select()
        .from(s.outbox)
        .where(
          and(
            eq(s.outbox.homeownerId, DEV),
            eq(s.outbox.metric, METRICS.crewNearby),
            eq(s.outbox.dealId, d.id),
          ),
        )
        .all()
    expect(alert()).toHaveLength(1)
    stopAlerts(db, DEV)
    expect(alert()).toHaveLength(0)
  })
})

describe('telling Klaviyo about choices', () => {
  const MINUTE = 60_000
  const at = (ms: number) => () => new Date(Date.now() + ms)
  let calls: string[], failure: Error | null, gateway: MessagingGateway

  beforeEach(() => {
    calls = []
    failure = null
    const record = async (name: string) => {
      calls.push(name)
      if (failure) throw failure
    }
    gateway = {
      ...demoGateway(db),
      subscribe: () => record('subscribe'),
      unsubscribe: () => record('unsubscribe'),
      askToConfirm: () => record('confirm'),
      send: (e) => record(e.metric),
    }
  })

  it('retries a stop after any kind of error, for as long as it takes', async () => {
    stopAlerts(db, DEV)
    for (const [i, error] of [new RetryLater('503'), new Error('401'), new NotAllowed()].entries()) {
      failure = error
      expect(await drainOutbox(db, gateway, at(i * 31 * MINUTE))).toMatchObject({
        retrying: 1,
        failed: 0,
        blocked: 0,
      })
    }
    db.update(s.outbox).set({ attempts: 500 }).where(eq(s.outbox.metric, UNSUBSCRIBE)).run()
    expect((await drainOutbox(db, gateway, at(3 * 31 * MINUTE))).retrying).toBe(1)
    failure = null
    expect((await drainOutbox(db, gateway, at(30 * 24 * 60 * MINUTE))).sent).toBe(1)
    expect(calls).toEqual(Array(5).fill('unsubscribe'))
  })

  it('never lets an older Subscribe undo a newer stop', async () => {
    const pat = created()
    failure = new RetryLater('503')
    await drainOutbox(db, gateway)
    stopAlerts(db, pat.id)
    failure = null
    await drainOutbox(db, gateway, at(31 * MINUTE))
    expect(calls).toEqual(['subscribe', 'unsubscribe'])
    expect(choices(pat.id).map((c) => [c.metric, c.status])).toEqual([[UNSUBSCRIBE, 'sent']])
  })

  it('passes on a stop before asking the person to confirm, even after an outage', async () => {
    stopAlerts(db, DEV)
    failure = new RetryLater('503')
    await drainOutbox(db, gateway)
    startAlerts(db, DEV)
    failure = null
    await drainOutbox(db, gateway, at(31 * MINUTE))
    expect(calls).toEqual(['unsubscribe', 'unsubscribe', 'confirm'])
    expect(choices(DEV).map((c) => [c.metric, c.status])).toEqual([[UNSUBSCRIBE, 'sent']])
  })

  it('sends one stop and one question when choices come in the same instant', async () => {
    const now = new Date()
    stopAlerts(db, DEV, now)
    startAlerts(db, DEV, now)
    stopAlerts(db, DEV, now)
    await drainOutbox(db, gateway)
    expect(calls).toEqual(['unsubscribe', 'confirm'])
    expect(history(DEV)).toHaveLength(2)
  })

  it('goes by the order of choices, not the clock', async () => {
    const pat = created()
    stopAlerts(db, pat.id, new Date(Date.now() - 60 * MINUTE))
    await drainOutbox(db, gateway)
    expect(calls).toEqual(['unsubscribe'])
  })

  it.each(['succeeds', 'fails'])('holds a stop until a Subscribe already on its way %s', async (ending) => {
    const pat = created()
    let finish = () => {}
    const onItsWay = new Promise<void>((resolve, reject) => {
      finish = ending === 'succeeds' ? resolve : () => reject(new RetryLater('timeout'))
    })
    const slow = {
      ...gateway,
      subscribe: async () => {
        calls.push('subscribe')
        await onItsWay
        calls.push('subscribe ended')
      },
    }
    const first = drainOutbox(db, slow)
    stopAlerts(db, pat.id)
    await drainOutbox(db, slow)
    expect(calls).toEqual(['subscribe'])
    finish()
    await first
    await drainOutbox(db, slow, at(31 * MINUTE))
    expect(calls).toEqual(['subscribe', ...(ending === 'succeeds' ? ['subscribe ended'] : []), 'unsubscribe'])
  })

  it('takes over from a Subscribe whose process died', async () => {
    const pat = created()
    db.update(s.outbox)
      .set({ status: 'sending', nextAttemptAt: at(MINUTE)() })
      .where(eq(s.outbox.homeownerId, pat.id))
      .run()
    stopAlerts(db, pat.id)
    await drainOutbox(db, gateway)
    expect(calls).toEqual([])
    await drainOutbox(db, gateway, at(2 * MINUTE))
    expect(calls).toEqual(['unsubscribe'])
  })

  it('holds that person’s other events until the stop has gone through, and nobody else’s', async () => {
    const d = await publish()
    db.update(s.outbox).set({ status: 'sent' }).run()
    joinDeal(db, site, d.id, { homeownerId: DEV }, 'email')
    joinDeal(db, site, d.id, { ...home, wantsUpdates: false, wantsAlerts: false }, 'link')
    stopAlerts(db, DEV)
    const down = {
      ...gateway,
      unsubscribe: async () => {
        throw new RetryLater('503')
      },
      send: async (e: { person: { id: string } }) => {
        calls.push(e.person.id === DEV ? 'Dev' : 'neighbor')
      },
    }
    await drainOutbox(db, down)
    expect(new Set(calls)).toEqual(new Set(['neighbor']))
    calls = []
    await drainOutbox(
      db,
      {
        ...down,
        unsubscribe: async () => {
          calls.push('unsubscribe')
        },
      },
      at(31 * MINUTE),
    )
    expect(calls[0]).toBe('unsubscribe')
    expect(calls).toContain('Dev')
  })

  it('leaves other people’s choices alone', async () => {
    const pat = created()
    stopAlerts(db, DEV)
    await drainOutbox(db, gateway)
    expect(calls.sort()).toEqual(['subscribe', 'unsubscribe'])
    expect(choices(pat.id)).toHaveLength(1)
  })
})
