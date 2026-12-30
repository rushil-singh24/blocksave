import { and, eq, inArray, lt } from 'drizzle-orm'
import { localDate } from '@/domain/dates'
import { assertMove } from '@/domain/deal-state'
import { blockFigures, lessonFrom, type Responses } from '@/domain/results'
import { METRICS } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, deal, dealJoin, engagement, JOIN_CHANNELS } from '../db/schema'
import { activeJoins, currentPrice, dealFacts, membersOf, pricesFor, type Deal, type Site } from './deals'
import { enqueue } from './outbox'

/** The block, only if this business owns it. */
export const ownedDeal = (db: Db, businessId: string, dealId: string): Deal | undefined =>
  db
    .select()
    .from(deal)
    .where(and(eq(deal.id, dealId), eq(deal.businessId, businessId)))
    .get()

/** Simulated blocks can finish early, because a demo cannot wait for the date. */
export const canCompleteNow = (d: Pick<Deal, 'state' | 'isSimulated' | 'serviceDate'>, now = new Date()) =>
  d.state === 'confirmed' && (d.isSimulated || localDate(now) >= d.serviceDate)

export type CompleteResult =
  { ok: true; served: number } | { ok: false; reason: 'not_found' | 'not_ready' | 'nobody' }

/** Records which homes were done and closes the block. A second call changes nothing and queues nothing. */
export function completeDeal(
  db: Db,
  site: Site,
  businessId: string,
  dealId: string,
  joinIds: string[],
  now = new Date(),
): CompleteResult {
  return db.transaction(
    (tx): CompleteResult => {
      const d = ownedDeal(db, businessId, dealId)
      if (!d) return { ok: false, reason: 'not_found' }
      const joins = activeJoins(db, dealId)
      if (d.state === 'completed') return { ok: true, served: joins.filter((j) => j.servedAt).length }
      if (!canCompleteNow(d, now)) return { ok: false, reason: 'not_ready' }
      const served = joins.filter((j) => joinIds.includes(j.id))
      if (!served.length) return { ok: false, reason: 'nobody' }

      assertMove(d.state, 'completed')
      tx.update(deal).set({ state: 'completed' }).where(eq(deal.id, dealId)).run()
      tx.update(dealJoin)
        .set({ servedAt: now })
        .where(
          inArray(
            dealJoin.id,
            served.map((j) => j.id),
          ),
        )
        .run()
      const prices = pricesFor(db, dealId)
      const oneHome = prices[0]!.priceCents,
        final = currentPrice(prices, d.peakHomes)
      const facts = {
        ...dealFacts(db, d),
        final_price: final / 100,
        one_home_price: oneHome / 100,
        saved: final < oneHome ? (oneHome - final) / 100 : null,
        homes_served: served.length,
        // For passing on, so it names nobody. `via=link` says it was shared.
        share_link: `${site.appUrl}/signup?via=link`,
      }
      enqueue(
        tx,
        membersOf(served).map((j) => ({
          id: `job-completed:${j.id}`,
          metric: METRICS.jobCompleted,
          homeownerId: j.homeownerId,
          dealId,
          properties: { ...facts, email_ok: j.wantsUpdates },
        })),
        now,
      )
      return { ok: true, served: served.length }
    },
    { behavior: 'immediate' },
  )
}

/** Real figures once the block is completed. Until then, what to expect from the homes joined, or from the minimum. */
export function blockResults(db: Db, d: Deal) {
  const joins = activeJoins(db, d.id)
  const isFinal = d.state === 'completed'
  const counted = isFinal ? joins.filter((j) => j.servedAt) : joins
  const homes = isFinal ? counted.length : Math.max(counted.length, d.minHomes)
  return {
    isFinal,
    homesJoined: joins.length,
    figures: blockFigures(pricesFor(db, d.id), d.peakHomes, homes),
    channels: JOIN_CHANNELS.map((channel) => ({
      channel,
      homes: counted.filter((j) => j.channel === channel).length,
    })),
  }
}

/** One response per person per block, counted only for people who were alerted, as in the ranking. */
export function tally(rows: { dealId: string | null; homeownerId: string; kind: string }[]): Responses {
  const pairs = new Map<string, Set<string>>()
  for (const r of rows) {
    const key = `${r.dealId}:${r.homeownerId}`
    pairs.set(key, (pairs.get(key) ?? new Set()).add(r.kind))
  }
  const alerted = [...pairs.values()].filter((kinds) => kinds.has('received'))
  return {
    alerted: alerted.length,
    engaged: alerted.filter((kinds) => ['clicked', 'viewed', 'joined'].some((k) => kinds.has(k))).length,
  }
}

/** How this block's responses compare with every earlier block in the neighborhood. */
export function lessonFor(db: Db, d: Deal): string {
  const place = db.select({ label: area.label }).from(area).where(eq(area.id, d.areaId)).get()!
  const responses = (which: ReturnType<typeof eq>) =>
    tally(
      db
        .select({ dealId: engagement.dealId, homeownerId: engagement.homeownerId, kind: engagement.kind })
        .from(engagement)
        .innerJoin(deal, eq(deal.id, engagement.dealId))
        .where(and(eq(engagement.areaId, d.areaId), which))
        .all(),
    )
  const earlier = d.publishedAt ? responses(lt(deal.publishedAt, d.publishedAt)) : { alerted: 0, engaged: 0 }
  return lessonFrom(place.label.split(',')[0]!, earlier, responses(eq(deal.id, d.id)))
}
