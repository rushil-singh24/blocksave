import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { MAX_JOIN_MILES } from '@/domain/config'
import { milesBetween } from '@/domain/geo'
import type { PriceLevel } from '@/domain/pricing'
import { METRICS, SUBSCRIBE } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, business, consent, deal, dealJoin, homeowner, homeownerService } from '../db/schema'
import { askToConfirm } from './consent'
import { ALERT_CONSENT, UPDATES_CONSENT } from './consent-text'
import {
  activeJoins,
  areasOf,
  currentPrice,
  dealFacts,
  dealUrl,
  membersOf,
  pricesFor,
  streetFor,
  type Deal,
  type Site,
} from './deals'
import { enqueue, type NewEvent, type Tx } from './outbox'
import { homeAddress, normalizeAddress, type Place } from './places'

export { ALERT_CONSENT, UPDATES_CONSENT }

export type Channel = 'email' | 'flyer' | 'link'

export const newJoiner = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(80),
  email: z.email('Enter an email address, like name@example.com').transform((e) => e.toLowerCase()),
  address: z.string().trim().min(5, 'Enter your street address').max(200),
  wantsUpdates: z.boolean(),
  wantsAlerts: z.boolean(),
})

export type Joiner = { homeownerId: string } | (z.output<typeof newJoiner> & { place: Place })

export type JoinResult =
  | {
      ok: true
      joinId: string
      homeownerId: string
      priceCents: number
      homesJoined: number
      willEmail: boolean
      mustConfirm: boolean
    }
  | { ok: false; reason: 'full' | 'duplicate' | 'closed' | 'too_far' }

type Join = ReturnType<typeof activeJoins>[number]
type Homeowner = typeof homeowner.$inferSelect
type NewJoiner = Exclude<Joiner, { homeownerId: string }>
type Home = Pick<Homeowner, 'name' | 'address' | 'lat' | 'lon' | 'areaId'>
type Refusal = Extract<JoinResult, { ok: false }>['reason']

const isNew = (joiner: Joiner): joiner is NewJoiner => !('homeownerId' in joiner)

const homeOf = ({ name, address, place }: NewJoiner): Home => ({
  name,
  address: homeAddress(place.matchedAddress, address),
  lat: place.lat,
  lon: place.lon,
  areaId: place.areaId,
})

/** Why this home cannot join, if it cannot. */
function refusalFor(db: Db, d: Deal, joins: Join[], home: Home, homeownerId?: string): Refusal | null {
  const homeKey = normalizeAddress(home.address)
  if (joins.some((j) => j.homeKey === homeKey || (homeownerId && j.homeownerId === homeownerId)))
    return 'duplicate'
  if (joins.length >= d.maxHomes) return 'full'
  if (areasOf(db, d).some((a) => a.id === home.areaId)) return null
  const center = db.select({ lat: area.lat, lon: area.lon }).from(area).where(eq(area.id, d.areaId)).get()!
  return milesBetween(home, center) > MAX_JOIN_MILES ? 'too_far' : null
}

/** The person with this email, or a new one. */
function findOrAdd(tx: Tx, { email }: NewJoiner, home: Home, channel: Channel): Homeowner {
  const known = tx.select().from(homeowner).where(eq(homeowner.email, email)).get()
  // .test is reserved and can never receive mail, so those people are always part of a demo.
  return (
    known ??
    tx
      .insert(homeowner)
      .values({ ...home, email, signupSource: channel, isSimulated: email.endsWith('.test') })
      .returning()
      .get()
  )
}

/** Saves the boxes someone just ticked, and passes their consent on to Klaviyo. */
function saveChoices(
  tx: Tx,
  d: Deal,
  person: Homeowner,
  { wantsAlerts, wantsUpdates }: NewJoiner,
  channel: Channel,
  now: Date,
) {
  if (wantsAlerts) {
    const { service } = tx
      .select({ service: business.service })
      .from(business)
      .where(eq(business.id, d.businessId))
      .get()!
    tx.insert(homeownerService).values({ homeownerId: person.id, service }).onConflictDoNothing().run()
  }
  // Both boxes start empty, so going on from here means the person has just ticked one.
  if (!wantsAlerts && !wantsUpdates) return
  // Whoever is filling in this form may not own the inbox.
  if (person.emailsStopped) return askToConfirm(tx, person.id, { alerts: wantsAlerts }, now)

  const agree = (textVersion: string) =>
    tx
      .insert(consent)
      .values({
        homeownerId: person.id,
        granted: true,
        textVersion,
        source: `join:${channel}`,
        createdAt: now,
      })
      .run()
  if (wantsAlerts) {
    tx.update(homeowner).set({ alertsOn: true }).where(eq(homeowner.id, person.id)).run()
    agree(ALERT_CONSENT.version)
  }
  if (wantsUpdates) agree(UPDATES_CONSENT.version)
  enqueue(
    tx,
    [
      {
        id: `subscribe:${d.id}:${person.id}:${now.getTime()}`,
        metric: SUBSCRIBE,
        homeownerId: person.id,
        dealId: d.id,
        properties: {},
      },
    ],
    now,
  )
}

/** What Klaviyo hears: the join itself, the flyer that led to it, and a lower price for everyone who joined before. */
function joinEvents(
  db: Db,
  site: Site,
  d: Deal,
  before: Join[],
  joined: Join & { homeownerId: string },
  prices: PriceLevel[],
  peakHomes: number,
): NewEvent[] {
  const { homeownerId, channel } = joined,
    dealId = d.id
  const homesJoined = before.length + 1
  const oldPrice = currentPrice(prices, d.peakHomes),
    price = currentPrice(prices, peakHomes)
  const facts = dealFacts(db, d)
  const progress = { homes_joined: homesJoined, street: streetFor(prices, homesJoined, peakHomes) }
  const nextDrop = prices.find((p) => p.homes > peakHomes && p.priceCents < price)

  const events: NewEvent[] = [
    {
      id: `deal-joined:${joined.id}`,
      metric: METRICS.dealJoined,
      homeownerId,
      dealId,
      properties: {
        ...facts,
        ...progress,
        source: channel,
        email_ok: joined.wantsUpdates,
        price_now: price / 100,
        homes_to_next_drop: nextDrop ? nextDrop.homes - homesJoined : null,
        next_price: nextDrop ? nextDrop.priceCents / 100 : null,
        link: dealUrl(site, d, homeownerId),
        share_link: dealUrl(site, d),
      },
    },
  ]
  if (channel === 'flyer')
    events.push({
      id: `flyer-scanned:${dealId}:${homeownerId}`,
      metric: METRICS.flyerScanned,
      homeownerId,
      dealId,
      properties: { ...facts, source: 'flyer' },
    })
  if (price === oldPrice) return events

  const toTell = membersOf(before).filter((j) => j.wantsUpdates)
  return events.concat(
    toTell.map((j) => ({
      id: `price-dropped:${j.id}:${price}`,
      metric: METRICS.priceDropped,
      homeownerId: j.homeownerId,
      dealId,
      properties: {
        ...facts,
        ...progress,
        old_price: oldPrice / 100,
        new_price: price / 100,
        email_ok: true,
        link: dealUrl(site, d, j.homeownerId),
      },
    })),
  )
}

/**
 * Checks capacity and books in one write transaction, so two people can never take the last spot.
 * Events go to the outbox in the same transaction: Klaviyo being down cannot stop a join.
 */
export function joinDeal(
  db: Db,
  site: Site,
  dealId: string,
  joiner: Joiner,
  channel: Channel,
  now = new Date(),
): JoinResult {
  const refuse = (reason: Refusal): JoinResult => ({ ok: false, reason })
  return db.transaction(
    (tx): JoinResult => {
      const d = tx.select().from(deal).where(eq(deal.id, dealId)).get()
      if (!d || d.state !== 'open' || d.cutoffAt <= now) return refuse('closed')
      const known = isNew(joiner)
        ? undefined
        : tx.select().from(homeowner).where(eq(homeowner.id, joiner.homeownerId)).get()
      const home = isNew(joiner) ? homeOf(joiner) : known
      if (!home) return refuse('closed')

      const joins = activeJoins(db, dealId)
      const refusal = refusalFor(db, d, joins, home, known?.id)
      if (refusal) return refuse(refusal)

      const person = isNew(joiner) ? findOrAdd(tx, joiner, home, channel) : known!
      if (joins.some((j) => j.homeownerId === person.id)) return refuse('duplicate')
      if (isNew(joiner)) saveChoices(tx, d, person, joiner, channel, now)

      // A known person agreed to booking emails when they turned alerts on. With alerts off, we send them none.
      const wantsUpdates = isNew(joiner) ? joiner.wantsUpdates : person.alertsOn
      const { name, address, lat, lon } = home
      const joined = tx
        .insert(dealJoin)
        .values({
          dealId,
          homeownerId: person.id,
          homeKey: normalizeAddress(address),
          name,
          address,
          lat,
          lon,
          wantsUpdates,
          channel,
          createdAt: now,
        })
        .returning()
        .get()

      const homesJoined = joins.length + 1
      const peakHomes = Math.max(d.peakHomes, homesJoined)
      tx.update(deal).set({ peakHomes }).where(eq(deal.id, dealId)).run()
      const prices = pricesFor(db, dealId)
      enqueue(
        tx,
        joinEvents(db, site, d, joins, { ...joined, homeownerId: person.id }, prices, peakHomes),
        now,
      )

      return {
        ok: true,
        joinId: joined.id,
        homeownerId: person.id,
        homesJoined,
        priceCents: currentPrice(prices, peakHomes),
        willEmail: wantsUpdates && !person.emailsStopped,
        mustConfirm: wantsUpdates && person.emailsStopped,
      }
    },
    { behavior: 'immediate' },
  )
}

/** Frees the spot. The price everyone already reached does not go back up. */
export function cancelJoin(db: Db, joinId: string, now = new Date()): boolean {
  return db.transaction(
    (tx) => {
      const row = tx
        .select({ id: dealJoin.id })
        .from(dealJoin)
        .innerJoin(deal, eq(deal.id, dealJoin.dealId))
        .where(and(eq(dealJoin.id, joinId), isNull(dealJoin.cancelledAt), eq(deal.state, 'open')))
        .get()
      if (!row) return false
      tx.update(dealJoin).set({ cancelledAt: now }).where(eq(dealJoin.id, joinId)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
