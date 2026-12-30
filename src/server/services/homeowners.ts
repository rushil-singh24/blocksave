import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { SERVICE_KEYS, type Service } from '@/domain/services'
import { METRICS, SUBSCRIBE, UNSUBSCRIBE } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import {
  account,
  area,
  business,
  consent,
  deal,
  dealJoin,
  flyerBatch,
  homeowner,
  homeownerService,
  outbox,
  user,
} from '../db/schema'
import { activeJoins, currentPrice, membersOf, pricesFor, type Deal } from './deals'
import { askToConfirm, stopEmails } from './consent'
import { ALERT_CONSENT, cancelJoin, newJoiner } from './joins'
import { readJoinToken, readLinkToken } from './links'
import { enqueue, type Tx } from './outbox'
import { homeAddress, type Place } from './places'

export type Homeowner = typeof homeowner.$inferSelect

export const SERVICE_SLUGS = SERVICE_KEYS

export const servicesInput = z.array(z.enum(SERVICE_SLUGS)).min(1, 'Choose at least one service')

/** For someone who is signed in but has no home saved yet. */
export const homeInput = newJoiner
  .pick({ name: true, address: true })
  .extend({ services: servicesInput, wantsAlerts: z.boolean() })
export const signupInput = homeInput.extend({
  email: newJoiner.shape.email,
  password: z.string().min(10, 'Use at least 10 characters').max(128, 'Use at most 128 characters'),
})

export type NewHome = z.output<typeof homeInput> & { email: string; place: Place }

/**
 * Saves the account, home, services and consent together, so a failure leaves nothing behind.
 * Nobody has proved they own the email yet. If it is already in use, by an account or by someone who
 * joined a block without one, this refuses: attaching that record would hand over a stranger's address.
 */
export function createHomeowner(
  db: Db,
  home: NewHome,
  login: { passwordHash: string } | { userId: string },
  now = new Date(),
): { ok: true; homeownerId: string } | { ok: false; reason: 'email_in_use' } {
  return db.transaction(
    (tx) => {
      const { name, email, place } = home
      if (tx.select({ id: homeowner.id }).from(homeowner).where(eq(homeowner.email, email)).get())
        return { ok: false, reason: 'email_in_use' }

      let userId: string
      if ('userId' in login) {
        userId = login.userId
      } else {
        if (tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get())
          return { ok: false, reason: 'email_in_use' }
        // The same two rows Better Auth writes. Its own call cannot take part in this transaction.
        userId = crypto.randomUUID()
        tx.insert(user)
          .values({ id: userId, name, email, role: 'homeowner', createdAt: now, updatedAt: now })
          .run()
        tx.insert(account)
          .values({
            id: crypto.randomUUID(),
            accountId: userId,
            providerId: 'credential',
            userId,
            password: login.passwordHash,
            createdAt: now,
            updatedAt: now,
          })
          .run()
      }

      const { id } = tx
        .insert(homeowner)
        .values({
          userId,
          name,
          email,
          address: homeAddress(place.matchedAddress, home.address),
          lat: place.lat,
          lon: place.lon,
          areaId: place.areaId,
          signupSource: 'link',
          isSimulated: email.endsWith('.test'),
          createdAt: now,
        })
        .returning({ id: homeowner.id })
        .get()
      tx.insert(homeownerService)
        .values(home.services.map((service) => ({ homeownerId: id, service })))
        .run()
      if (home.wantsAlerts) recordChoice(tx, id, true, 'signup', now)
      return { ok: true, homeownerId: id }
    },
    { behavior: 'immediate' },
  )
}

/** Every choice is kept, and Klaviyo is told through the outbox so an outage cannot lose it. */
function recordChoice(tx: Tx, homeownerId: string, granted: boolean, source: string, now: Date) {
  if (granted) {
    tx.update(homeowner).set({ alertsOn: true, pausedUntil: null }).where(eq(homeowner.id, homeownerId)).run()
    tx.insert(consent)
      .values({ homeownerId, granted, textVersion: ALERT_CONSENT.version, source, createdAt: now })
      .run()
  } else stopEmails(tx, [homeownerId], 'stop-button', source, now)
  const { id } = tx
    .select({ id: consent.id })
    .from(consent)
    .where(eq(consent.homeownerId, homeownerId))
    .orderBy(desc(sql`rowid`))
    .get()!
  enqueue(
    tx,
    [
      {
        id: `${granted ? 'subscribe' : 'unsubscribe'}:${id}`,
        metric: granted ? SUBSCRIBE : UNSUBSCRIBE,
        homeownerId,
        properties: {},
      },
    ],
    now,
  )
}

const isOn = (tx: Tx, homeownerId: string) =>
  tx.select({ on: homeowner.alertsOn }).from(homeowner).where(eq(homeowner.id, homeownerId)).get()?.on

/** Call only for someone who has just ticked the consent box. After a stop, being signed in is not enough: nobody proved they own the inbox. */
export function startAlerts(db: Db, homeownerId: string, now = new Date()) {
  db.transaction(
    (tx) => {
      const person = tx.select().from(homeowner).where(eq(homeowner.id, homeownerId)).get()
      if (!person || person.alertsOn) return
      if (person.emailsStopped) askToConfirm(tx, homeownerId, { alerts: true }, now)
      else recordChoice(tx, homeownerId, true, 'preferences', now)
    },
    { behavior: 'immediate' },
  )
}

export function stopAlerts(db: Db, homeownerId: string, now = new Date()) {
  db.transaction(
    (tx) => {
      if (!isOn(tx, homeownerId)) return
      recordChoice(tx, homeownerId, false, 'preferences', now)
      // An alert held up by an outage must not arrive after they said stop.
      tx.delete(outbox)
        .where(
          and(
            eq(outbox.homeownerId, homeownerId),
            eq(outbox.metric, METRICS.crewNearby),
            eq(outbox.status, 'pending'),
          ),
        )
        .run()
    },
    { behavior: 'immediate' },
  )
}

export const PAUSES = { 14: '2 weeks', 30: '1 month', 90: '3 months' } as const
export const pauseInput = z.coerce.number().pipe(z.literal([14, 30, 90]))

/** Null resumes. */
export function pauseAlerts(db: Db, homeownerId: string, days: keyof typeof PAUSES | null, now = new Date()) {
  const pausedUntil = days === null ? null : new Date(now.getTime() + days * 86_400_000)
  db.update(homeowner)
    .set({ pausedUntil })
    .where(and(eq(homeowner.id, homeownerId), eq(homeowner.alertsOn, true)))
    .run()
}

export const servicesFor = (db: Db, homeownerId: string) =>
  db
    .select({ service: homeownerService.service })
    .from(homeownerService)
    .where(eq(homeownerService.homeownerId, homeownerId))
    .all()
    .map((s) => s.service)

export function setServices(db: Db, homeownerId: string, services: Service[]) {
  db.transaction(
    (tx) => {
      tx.delete(homeownerService).where(eq(homeownerService.homeownerId, homeownerId)).run()
      tx.insert(homeownerService)
        .values(services.map((service) => ({ homeownerId, service })))
        .run()
    },
    { behavior: 'immediate' },
  )
}

export type AlertStatus = 'on' | 'paused' | 'resting' | 'confirming' | 'off'

/** `resting` is alert fatigue: matching skips this person until they show interest again. */
export function alertStatus(person: Homeowner, now = new Date()): AlertStatus {
  if (!person.alertsOn) return person.confirmAskedAt && person.confirmAlerts ? 'confirming' : 'off'
  if (person.pausedUntil && person.pausedUntil > now) return 'paused'
  return person.isFatigued ? 'resting' : 'on'
}

function summary(db: Db, d: Deal) {
  const prices = pricesFor(db, d.id)
  const homes = activeJoins(db, d.id).length
  return {
    homes,
    spots: Math.max(0, d.maxHomes - homes),
    priceCents: currentPrice(prices, d.peakHomes),
    joinPriceCents: currentPrice(prices, Math.max(d.peakHomes, homes + 1)),
  }
}

const dealColumns = {
  deal,
  shop: business.name,
  service: business.service,
  customService: business.customService,
  label: area.label,
}

/** Blocks this person can join now, and the ones they are in. */
export function blocksFor(db: Db, person: Homeowner, now = new Date()) {
  const joined = db
    .select({ joinId: dealJoin.id, ...dealColumns })
    .from(dealJoin)
    .innerJoin(deal, eq(deal.id, dealJoin.dealId))
    .innerJoin(business, eq(business.id, deal.businessId))
    .innerJoin(area, eq(area.id, deal.areaId))
    .where(and(eq(dealJoin.homeownerId, person.id), isNull(dealJoin.cancelledAt)))
    .orderBy(desc(deal.serviceDate))
    .all()
    .map((row) => ({
      ...row,
      ...summary(db, row.deal),
      canLeave: row.deal.state === 'open' && row.deal.cutoffAt > now,
    }))
  const mine = new Set(joined.map((j) => j.deal.id))
  const nearby = db
    .select(dealColumns)
    .from(deal)
    .innerJoin(business, eq(business.id, deal.businessId))
    .innerJoin(area, eq(area.id, deal.areaId))
    .where(
      and(
        inArray(
          deal.id,
          db.select({ id: flyerBatch.dealId }).from(flyerBatch).where(eq(flyerBatch.areaId, person.areaId)),
        ),
        eq(deal.state, 'open'),
        gt(deal.cutoffAt, now),
        inArray(business.service, servicesFor(db, person.id)),
      ),
    )
    .orderBy(asc(deal.serviceDate))
    .all()
    .filter((row) => !mine.has(row.deal.id))
    .map((row) => ({ ...row, ...summary(db, row.deal) }))
  return { nearby, joined }
}

/** The booking behind a signed link: a personal one from an email, or the one given to someone who joined without an account. */
export function joinByLink(
  db: Db,
  secret: string,
  dealId: string,
  link: { h?: string | null; j?: string | null },
) {
  const homeownerId = readLinkToken(secret, dealId, link.h),
    joinId = readJoinToken(secret, dealId, link.j)
  return membersOf(activeJoins(db, dealId)).find(
    (join) => join.homeownerId === homeownerId || join.id === joinId,
  )
}

/** Leaves a block, only if this join is theirs and the block is still open. */
export function leaveBlock(db: Db, homeownerId: string, joinId: string, now = new Date()): boolean {
  const own = db
    .select({ id: dealJoin.id })
    .from(dealJoin)
    .innerJoin(deal, eq(deal.id, dealJoin.dealId))
    .where(and(eq(dealJoin.id, joinId), eq(dealJoin.homeownerId, homeownerId), gt(deal.cutoffAt, now)))
    .get()
  return own ? cancelJoin(db, own.id, now) : false
}
