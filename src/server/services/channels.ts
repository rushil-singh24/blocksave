import { and, eq } from 'drizzle-orm'
import { compareChannels, type ChannelComparison, type ChannelCounts } from '@/domain/channels'
import { PRIVACY_FLOOR } from '@/domain/config'
import { METRICS } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, deal, flyerBatch, homeowner, outbox, visit } from '../db/schema'
import { activeJoins, membersOf } from './deals'
import { homeAreas } from './home-area'

export interface AreaChannels extends Omit<ChannelCounts, 'alerts'>, ChannelComparison {
  areaId: string
  label: string
  /** Null means fewer than 5, and the real number stays on the server. */
  alerts: number | null
}

/** Email against paper in each neighborhood this business has offered a block to. */
export function channelsByArea(db: Db, businessId: string): AreaChannels[] {
  const labels = new Map(
    db
      .select({ id: area.id, label: area.label })
      .from(area)
      .all()
      .map((a) => [a.id, a.label]),
  )
  const places = new Map<string, { hasSmallBlock: boolean; counts: ChannelCounts }>()
  for (const d of db.select().from(deal).where(eq(deal.businessId, businessId)).all()) {
    const { offered, ofAlert, ofJoin } = homeAreas(db, d)
    const alerts = db
      .select({ id: outbox.homeownerId, areaId: homeowner.areaId })
      .from(outbox)
      .innerJoin(homeowner, eq(homeowner.id, outbox.homeownerId))
      .where(and(eq(outbox.dealId, d.id), eq(outbox.metric, METRICS.crewNearby), eq(outbox.status, 'sent')))
      .all()
      .map((a) => ({ id: a.id, areaId: ofAlert(a.areaId) }))
    // A customer the business booked itself came from neither channel.
    const joins = membersOf(activeJoins(db, d.id)).map((j) => ({ ...j, areaId: ofJoin(j) }))
    const flyers = db.select().from(flyerBatch).where(eq(flyerBatch.dealId, d.id)).all()
    const scans = db
      .select({ areaId: visit.areaId })
      .from(visit)
      .where(and(eq(visit.dealId, d.id), eq(visit.channel, 'flyer')))
      .all()

    for (const areaId of offered) {
      const place = places.get(areaId) ?? {
        hasSmallBlock: false,
        counts: { alerts: 0, emailJoins: 0, flyers: 0, flyerScans: 0, flyerJoins: 0 },
      }
      places.set(areaId, place)
      const { counts } = place
      const alerted = new Set(alerts.filter((a) => a.areaId === areaId).map((a) => a.id))
      const here = joins.filter((j) => j.areaId === areaId)
      // Adding 1 to 4 alerts from one block to the total would let someone subtract their way back to them.
      if (alerted.size >= PRIVACY_FLOOR) {
        counts.alerts += alerted.size
        // Only people who were alerted, so a forwarded email cannot push the rate past 100%.
        counts.emailJoins += here.filter((j) => j.channel === 'email' && alerted.has(j.homeownerId)).length
      } else if (alerted.size > 0) place.hasSmallBlock = true
      counts.flyers += flyers.filter((f) => f.areaId === areaId).reduce((total, f) => total + f.handedOut, 0)
      counts.flyerScans += scans.filter((v) => v.areaId === areaId).length
      counts.flyerJoins += here.filter((j) => j.channel === 'flyer').length
    }
  }
  return [...places]
    .map(([areaId, { hasSmallBlock, counts }]) => ({
      areaId,
      label: labels.get(areaId)!,
      ...counts,
      ...compareChannels(counts),
      alerts: counts.alerts === 0 && hasSmallBlock ? null : counts.alerts,
    }))
    .sort(
      (a, b) =>
        Number(a.verdict === 'not_enough') - Number(b.verdict === 'not_enough') ||
        a.label.localeCompare(b.label),
    )
}
