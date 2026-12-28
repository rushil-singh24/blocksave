import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../db/client'
import { deal, dealAlert, homeowner } from '../db/schema'
import type { Site } from '../services/deals'
import { joinDeal } from '../services/joins'
import { recordVisit } from '../services/visits'

/** Four simulated neighbors join and four more only look, most of them from the block's main neighborhood. Dev is left for the person giving the demo. */
export function simulateNeighbors(db: Db, site: Site, dealId: string): { joined: number; looked: number } {
  const alerted = db.select({ id: homeowner.id, isMain: eq(homeowner.areaId, deal.areaId).mapWith(Boolean) }).from(dealAlert).innerJoin(homeowner, eq(homeowner.id, dealAlert.homeownerId)).innerJoin(deal, eq(deal.id, dealAlert.dealId))
    .where(and(eq(dealAlert.dealId, dealId), eq(deal.state, 'open'), eq(homeowner.isSimulated, true), isNull(homeowner.userId))).orderBy(homeowner.id).all()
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
