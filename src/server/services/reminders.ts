import { and, between, eq, lte } from 'drizzle-orm'
import { REMINDER, TIME_ZONE } from '@/domain/config'
import { METRICS } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { deal, outbox } from '../db/schema'
import {
  activeJoins,
  currentPrice,
  dealFacts,
  dealUrl,
  pricesFor,
  streetFor,
  type Deal,
  type Site,
} from './deals'
import { remindable } from './matching'
import { enqueue } from './outbox'

const hours = (n: number) => n * 3_600_000

/** What the reader needs to decide: the price today, what their joining does to it, and until when. */
function reminderFacts(db: Db, d: Deal) {
  const homesJoined = activeJoins(db, d.id).length
  const prices = pricesFor(db, d.id)
  const price = currentPrice(prices, d.peakHomes)
  const yourPrice = currentPrice(prices, Math.max(d.peakHomes, homesJoined + 1))
  const nextDrop = prices.find((p) => p.homes > d.peakHomes && p.priceCents < price)
  const day = d.cutoffAt.toLocaleDateString('en-US', {
    timeZone: TIME_ZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const time = d.cutoffAt.toLocaleTimeString('en-US', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    minute: d.cutoffAt.getUTCMinutes() ? '2-digit' : undefined,
  })
  return {
    ...dealFacts(db, d),
    deadline: `${day} at ${time}`,
    homes_joined: homesJoined,
    homes_text: homesJoined === 1 ? '1 home has' : `${homesJoined || 'No'} homes have`,
    price_now: price / 100,
    your_price: yourPrice / 100,
    drops_with_you: yourPrice < price,
    next_price: nextDrop ? nextDrop.priceCents / 100 : null,
    homes_to_next_drop: nextDrop ? nextDrop.homes - homesJoined : null,
    homes_needed: homesJoined < d.minHomes ? d.minHomes - homesJoined : null,
    street: streetFor(prices, homesJoined, d.peakHomes),
  }
}

/** Queues one reminder for each person who first looked by `lookedBy` and has not joined. The fixed id makes a repeat harmless. */
export function remindLookers(db: Db, site: Site, dealId: string, lookedBy: Date, now = new Date()): number {
  return db.transaction(
    (tx) => {
      const about = (metric: string) =>
        tx
          .select({ id: outbox.homeownerId })
          .from(outbox)
          .where(and(eq(outbox.dealId, dealId), eq(outbox.metric, metric), lte(outbox.occurredAt, lookedBy)))
          .all()
          .map((r) => r.id)
      const looked = new Set(about(METRICS.dealViewed))
      const done = new Set(
        tx
          .select({ id: outbox.homeownerId })
          .from(outbox)
          .where(and(eq(outbox.dealId, dealId), eq(outbox.metric, METRICS.closingSoon)))
          .all()
          .map((r) => r.id),
      )
      const people = remindable(tx, dealId, now).filter((p) => looked.has(p.id) && !done.has(p.id))
      if (!people.length) return 0
      const d = tx.select().from(deal).where(eq(deal.id, dealId)).get()!
      const facts = reminderFacts(db, d)
      enqueue(
        tx,
        people.map((p) => ({
          id: `closing-soon:${d.id}:${p.id}`,
          metric: METRICS.closingSoon,
          homeownerId: p.id,
          dealId: d.id,
          properties: { ...facts, link: dealUrl(site, d, p.id) },
        })),
        now,
      )
      return people.length
    },
    { behavior: 'immediate' },
  )
}

/**
 * Runs every few seconds. The app picks the moment and not a delay in Klaviyo, because every block has its own
 * deadline, and only the app knows who has joined in the meantime.
 */
export function queueReminders(db: Db, site: Site, now = new Date()): number {
  const at = now.getTime()
  const closing = db
    .select({ id: deal.id })
    .from(deal)
    .where(
      and(
        eq(deal.state, 'open'),
        between(
          deal.cutoffAt,
          new Date(at + hours(REMINDER.stopHoursBefore)),
          new Date(at + hours(REMINDER.hoursBefore)),
        ),
      ),
    )
    .all()
  return closing.reduce(
    (n, { id }) => n + remindLookers(db, site, id, new Date(at - hours(REMINDER.hoursAfterLooking)), now),
    0,
  )
}
