import { and, eq, gt, inArray, isNull } from 'drizzle-orm'
import { METRICS, type MessagingGateway } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { deal, homeowner, outbox } from '../db/schema'
import { alertsFor, type Site } from '../services/deals'
import { joinDeal } from '../services/joins'
import { drainOutbox } from '../services/outbox'
import { recordVisit } from '../services/visits'

/**
 * Plays the days after a block opens. The rest of the neighborhood gets its turn to hear, then four simulated neighbors join
 * and four more only look, most of them from the block's main neighborhood. Dev is left for the person giving the demo.
 */
export async function simulateNeighbors(
  db: Db,
  gateway: MessagingGateway,
  site: Site,
  dealId: string,
): Promise<{ joined: number; looked: number }> {
  const now = new Date()
  db.update(outbox)
    .set({ occurredAt: now, nextAttemptAt: now })
    .where(
      and(
        eq(outbox.dealId, dealId),
        eq(outbox.metric, METRICS.crewNearby),
        eq(outbox.status, 'pending'),
        gt(outbox.occurredAt, now),
      ),
    )
    .run()
  await drainOutbox(db, gateway)
  const alerted = db
    .select({ id: homeowner.id, isMain: eq(homeowner.areaId, deal.areaId).mapWith(Boolean) })
    .from(homeowner)
    .innerJoin(deal, eq(deal.id, dealId))
    .where(
      and(
        inArray(homeowner.id, alertsFor(db, dealId).homeownerIds),
        eq(deal.state, 'open'),
        eq(homeowner.isSimulated, true),
        isNull(homeowner.userId),
      ),
    )
    .orderBy(homeowner.id)
    .all()
  const others = alerted.filter((p) => !p.isMain)
  const main = alerted.filter((p) => p.isMain).slice(0, others.length ? 6 : 8)
  const people = [...main, ...others.slice(0, 8 - main.length)]
  let joined = 0
  people.forEach(({ id }, i) => {
    recordVisit(db, { dealId, channel: 'email', visitorId: `simulated-${id}`, homeownerId: id })
    if (i % 2 === 0 && joinDeal(db, site, dealId, { homeownerId: id }, 'email').ok) joined++
  })
  return { joined, looked: people.length - joined }
}
