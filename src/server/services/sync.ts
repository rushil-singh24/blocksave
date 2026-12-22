import { eq, inArray } from 'drizzle-orm'
import type { MessagingGateway } from '@/integrations/messaging/types'
import type { RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import { business, deal, engagement, homeowner, rankSnapshot, syncCursor } from '../db/schema'
import { getInsights } from './insights'

const CURSOR = 'engagement'
/** Events can arrive slightly out of order, so each run looks back a little. Repeats are ignored by id. */
const OVERLAP_MS = 5 * 60_000

/** Reads engagement back and stores it by area and deal. Returns how many events were new. */
export async function syncEngagement(db: Db, gateway: MessagingGateway, provider: RoutingProvider, now = new Date()): Promise<number> {
  const cursor = db.select().from(syncCursor).where(eq(syncCursor.metric, CURSOR)).get()
  const since = cursor ? new Date(cursor.since.getTime() - OVERLAP_MS) : new Date(0)
  const [events, fatigued] = await Promise.all([gateway.readEngagement(since), gateway.readFatigued()])

  const areaOf = new Map(db.select({ id: homeowner.id, areaId: homeowner.areaId }).from(homeowner).all().map((p) => [p.id, p.areaId]))
  const deals = new Set(db.select({ id: deal.id }).from(deal).all().map((d) => d.id))
  const seen = new Set(db.select({ id: engagement.klaviyoEventId }).from(engagement).all().map((e) => e.id))
  const fresh = events.filter((e) => areaOf.has(e.homeownerId) && !seen.has(e.id))

  // Remember where everything stood before this news, so the screen can explain what moved.
  const standings = fresh.length
    ? await Promise.all(db.select().from(business).all().map(async (b) => ({ businessId: b.id, areas: (await getInsights(db, provider, b, now)).areas })))
    : []

  db.transaction((tx) => {
    for (const { businessId, areas } of standings) {
      if (areas.length) tx.insert(rankSnapshot).values(areas.map((a) => ({ businessId, areaId: a.areaId, rank: a.rank, engaged: a.engaged, joined: a.joined, flyerScans: a.flyerScans, takenAt: now }))).run()
    }
    for (const e of fresh) {
      tx.insert(engagement).values({
        klaviyoEventId: e.id, kind: e.kind, homeownerId: e.homeownerId, areaId: areaOf.get(e.homeownerId)!,
        dealId: e.dealId && deals.has(e.dealId) ? e.dealId : null, channel: e.channel, occurredAt: e.occurredAt,
      }).onConflictDoNothing().run()
    }
    tx.update(homeowner).set({ isFatigued: false }).run()
    if (fatigued.size) tx.update(homeowner).set({ isFatigued: true }).where(inArray(homeowner.id, [...fatigued])).run()
    tx.insert(syncCursor).values({ metric: CURSOR, since: now, syncedAt: now }).onConflictDoUpdate({ target: syncCursor.metric, set: { since: now, syncedAt: now } }).run()
  }, { behavior: 'immediate' })
  return fresh.length
}
