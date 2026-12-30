import { and, eq } from 'drizzle-orm'
import { METRICS } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { deal, flyerBatch, homeowner, visit } from '../db/schema'
import { areasOf, dealFacts } from './deals'
import type { Channel } from './joins'
import { enqueue } from './outbox'

export function flyerFor(db: Db, dealId: string, code: string | null | undefined) {
  return code
    ? db
        .select()
        .from(flyerBatch)
        .where(and(eq(flyerBatch.dealId, dealId), eq(flyerBatch.code, code)))
        .get()
    : undefined
}

/** Counts one visit per visitor and channel. Klaviyo hears about it only when we know who it is. */
export function recordVisit(
  db: Db,
  input: {
    dealId: string
    channel: Channel
    visitorId: string
    homeownerId: string | null
    flyerCode?: string | null
  },
  now = new Date(),
) {
  const d = db.select().from(deal).where(eq(deal.id, input.dealId)).get()
  if (!d) return
  const flyer = flyerFor(db, d.id, input.flyerCode)
  const channel = input.channel === 'flyer' && !flyer ? 'link' : input.channel
  const home = input.homeownerId
    ? db.select({ areaId: homeowner.areaId }).from(homeowner).where(eq(homeowner.id, input.homeownerId)).get()
        ?.areaId
    : undefined
  const areaId = flyer?.areaId ?? areasOf(db, d).find((a) => a.id === home)?.id ?? d.areaId
  db.transaction(
    (tx) => {
      tx.insert(visit)
        .values({
          dealId: d.id,
          areaId,
          channel,
          visitorId: input.visitorId,
          homeownerId: input.homeownerId,
          createdAt: now,
        })
        .onConflictDoNothing()
        .run()
      if (input.homeownerId) {
        enqueue(
          tx,
          [
            {
              id: `deal-viewed:${d.id}:${input.homeownerId}`,
              metric: METRICS.dealViewed,
              homeownerId: input.homeownerId,
              dealId: d.id,
              properties: { ...dealFacts(db, d), source: channel },
            },
          ],
          now,
        )
      }
    },
    { behavior: 'immediate' },
  )
}
