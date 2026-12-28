import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { MAX_JOIN_MILES } from '@/domain/config'
import { milesBetween } from '@/domain/geo'
import { METRICS, SUBSCRIBE } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, business, consent, deal, dealJoin, homeowner, homeownerService } from '../db/schema'
import { askToConfirm } from './consent'
import { ALERT_CONSENT, UPDATES_CONSENT } from './consent-text'
import { activeJoins, areasOf, currentPrice, dealFacts, dealUrl, membersOf, pricesFor, streetFor, type Site } from './deals'
import { enqueue, type NewEvent } from './outbox'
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
  | { ok: true; joinId: string; homeownerId: string; priceCents: number; homesJoined: number; willEmail: boolean; mustConfirm: boolean }
  | { ok: false; reason: 'full' | 'duplicate' | 'closed' | 'too_far' }

/**
 * Checks capacity and books in one write transaction, so two people can never take the last spot.
 * Events go to the outbox in the same transaction: Klaviyo being down cannot stop a join.
 */
export function joinDeal(db: Db, site: Site, dealId: string, joiner: Joiner, channel: Channel, now = new Date()): JoinResult {
  return db.transaction((tx): JoinResult => {
    const d = tx.select().from(deal).where(eq(deal.id, dealId)).get()
    if (!d || d.state !== 'open' || d.cutoffAt <= now) return { ok: false, reason: 'closed' }
    const joins = activeJoins(db, dealId)

    const known = 'homeownerId' in joiner ? tx.select().from(homeowner).where(eq(homeowner.id, joiner.homeownerId)).get() : undefined
    if ('homeownerId' in joiner && !known) return { ok: false, reason: 'closed' }
    const home = 'homeownerId' in joiner
      ? { name: known!.name, address: known!.address, lat: known!.lat, lon: known!.lon, areaId: known!.areaId }
      : { name: joiner.name, address: homeAddress(joiner.place.matchedAddress, joiner.address), lat: joiner.place.lat, lon: joiner.place.lon, areaId: joiner.place.areaId }
    const homeKey = normalizeAddress(home.address)

    if (joins.some((j) => j.homeKey === homeKey || (known && j.homeownerId === known.id))) return { ok: false, reason: 'duplicate' }
    if (joins.length >= d.maxHomes) return { ok: false, reason: 'full' }
    const center = tx.select({ lat: area.lat, lon: area.lon }).from(area).where(eq(area.id, d.areaId)).get()!
    if (!areasOf(db, d).some((a) => a.id === home.areaId) && milesBetween(home, center) > MAX_JOIN_MILES) return { ok: false, reason: 'too_far' }

    let person = known
    if (!('homeownerId' in joiner)) {
      // .test is reserved and can never receive mail, so those people are always part of a demo.
      person = tx.select().from(homeowner).where(eq(homeowner.email, joiner.email)).get() ??
        tx.insert(homeowner).values({ name: joiner.name, email: joiner.email, address: home.address, lat: home.lat, lon: home.lon, areaId: home.areaId, signupSource: channel, isSimulated: joiner.email.endsWith('.test') }).returning().get()
      if (joins.some((j) => j.homeownerId === person!.id)) return { ok: false, reason: 'duplicate' }
      if (joiner.wantsAlerts) {
        const { service } = tx.select({ service: business.service }).from(business).where(eq(business.id, d.businessId)).get()!
        tx.insert(homeownerService).values({ homeownerId: person.id, service }).onConflictDoNothing().run()
      }
      if (person.emailsStopped) {
        // Whoever is filling in this form may not own the inbox.
        if (joiner.wantsAlerts || joiner.wantsUpdates) askToConfirm(tx, person.id, { alerts: joiner.wantsAlerts }, now)
      } else {
        if (joiner.wantsAlerts) {
          tx.update(homeowner).set({ alertsOn: true }).where(eq(homeowner.id, person.id)).run()
          tx.insert(consent).values({ homeownerId: person.id, granted: true, textVersion: ALERT_CONSENT.version, source: `join:${channel}`, createdAt: now }).run()
        }
        if (joiner.wantsUpdates) tx.insert(consent).values({ homeownerId: person.id, granted: true, textVersion: UPDATES_CONSENT.version, source: `join:${channel}`, createdAt: now }).run()
        // Both boxes start empty, so reaching this line means the person has just ticked one.
        if (joiner.wantsAlerts || joiner.wantsUpdates) enqueue(tx, [{ id: `subscribe:${dealId}:${person.id}:${now.getTime()}`, metric: SUBSCRIBE, homeownerId: person.id, dealId, properties: {} }], now)
      }
    }
    const homeownerId = person!.id

    const joined = tx.insert(dealJoin).values({
      dealId, homeownerId, homeKey, name: home.name, address: home.address, lat: home.lat, lon: home.lon,
      // A known person agreed to booking emails when they turned alerts on. With alerts off, we send them none.
      wantsUpdates: 'homeownerId' in joiner ? known!.alertsOn : joiner.wantsUpdates, channel, createdAt: now,
    }).returning().get()

    const homesJoined = joins.length + 1
    const prices = pricesFor(db, dealId)
    const oldPrice = currentPrice(prices, d.peakHomes)
    const peakHomes = Math.max(d.peakHomes, homesJoined)
    const priceCents = currentPrice(prices, peakHomes)
    tx.update(deal).set({ peakHomes }).where(eq(deal.id, dealId)).run()

    const facts = dealFacts(db, d)
    const nextDrop = prices.find((p) => p.homes > peakHomes && p.priceCents < priceCents)
    const events: NewEvent[] = [{
      id: `deal-joined:${joined.id}`, metric: METRICS.dealJoined, homeownerId, dealId,
      properties: { ...facts, source: channel, email_ok: joined.wantsUpdates, street: streetFor(prices, homesJoined, peakHomes), price_now: priceCents / 100, homes_joined: homesJoined, homes_to_next_drop: nextDrop ? nextDrop.homes - homesJoined : null, next_price: nextDrop ? nextDrop.priceCents / 100 : null, link: dealUrl(site, d, homeownerId), share_link: dealUrl(site, d) },
    }]
    if (channel === 'flyer') events.push({ id: `flyer-scanned:${dealId}:${homeownerId}`, metric: METRICS.flyerScanned, homeownerId, dealId, properties: { ...facts, source: 'flyer' } })
    if (priceCents < oldPrice) {
      for (const j of membersOf(joins)) {
        if (j.wantsUpdates) events.push({ id: `price-dropped:${j.id}:${priceCents}`, metric: METRICS.priceDropped, homeownerId: j.homeownerId, dealId, properties: { ...facts, old_price: oldPrice / 100, new_price: priceCents / 100, homes_joined: homesJoined, email_ok: true, street: streetFor(prices, homesJoined, peakHomes), link: dealUrl(site, d, j.homeownerId) } })
      }
    }
    enqueue(tx, events, now)
    return { ok: true, joinId: joined.id, homeownerId, priceCents, homesJoined, willEmail: joined.wantsUpdates && !person!.emailsStopped, mustConfirm: joined.wantsUpdates && person!.emailsStopped }
  }, { behavior: 'immediate' })
}

/** Frees the spot. The price everyone already reached does not go back up. */
export function cancelJoin(db: Db, joinId: string, now = new Date()): boolean {
  return db.transaction((tx) => {
    const row = tx.select({ id: dealJoin.id }).from(dealJoin).innerJoin(deal, eq(deal.id, dealJoin.dealId))
      .where(and(eq(dealJoin.id, joinId), isNull(dealJoin.cancelledAt), eq(deal.state, 'open'))).get()
    if (!row) return false
    tx.update(dealJoin).set({ cancelledAt: now }).where(eq(dealJoin.id, joinId)).run()
    return true
  }, { behavior: 'immediate' })
}
