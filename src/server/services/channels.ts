import { and, count, eq } from 'drizzle-orm'
import { compareChannels, type ChannelComparison, type ChannelCounts } from '@/domain/channels'
import { PRIVACY_FLOOR } from '@/domain/config'
import { METRICS } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, deal, flyerBatch, outbox, visit } from '../db/schema'
import { activeJoins } from './deals'

export interface AreaChannels extends Omit<ChannelCounts, 'alerts'>, ChannelComparison {
  areaId: string
  label: string
  /** Null means fewer than 5, and the real number stays on the server. */
  alerts: number | null
}

/** Email against paper in each neighborhood where this business has opened a block. */
export function channelsByArea(db: Db, businessId: string): AreaChannels[] {
  const deals = db.select({ id: deal.id, areaId: deal.areaId, label: area.label }).from(deal).innerJoin(area, eq(area.id, deal.areaId)).where(eq(deal.businessId, businessId)).all()
  const places = new Map<string, { label: string; hasSmallBlock: boolean; counts: ChannelCounts }>()
  for (const d of deals) {
    const place = places.get(d.areaId) ?? { label: d.label, hasSmallBlock: false, counts: { alerts: 0, emailJoins: 0, flyers: 0, flyerScans: 0, flyerJoins: 0 } }
    places.set(d.areaId, place)
    const { counts } = place
    const alerted = new Set(db.select({ id: outbox.homeownerId }).from(outbox).where(and(eq(outbox.dealId, d.id), eq(outbox.metric, METRICS.crewNearby), eq(outbox.status, 'sent'))).all().map((r) => r.id))
    const joins = activeJoins(db, d.id)
    // Adding a block of 1 to 4 alerts to the total would let someone subtract their way back to it.
    if (alerted.size >= PRIVACY_FLOOR) {
      counts.alerts += alerted.size
      // Only people who were alerted, so a forwarded email cannot push the rate past 100%.
      counts.emailJoins += joins.filter((j) => j.channel === 'email' && j.homeownerId !== null && alerted.has(j.homeownerId)).length
    } else if (alerted.size > 0) place.hasSmallBlock = true
    for (const f of db.select({ n: flyerBatch.handedOut }).from(flyerBatch).where(eq(flyerBatch.dealId, d.id)).all()) counts.flyers += f.n
    counts.flyerScans += db.select({ n: count() }).from(visit).where(and(eq(visit.dealId, d.id), eq(visit.channel, 'flyer'))).get()!.n
    counts.flyerJoins += joins.filter((j) => j.channel === 'flyer').length
  }
  return [...places].map(([areaId, { label, hasSmallBlock, counts }]) => ({
    areaId, label, ...counts, ...compareChannels(counts), alerts: counts.alerts === 0 && hasSmallBlock ? null : counts.alerts,
  })).sort((a, b) => Number(a.verdict === 'not_enough') - Number(b.verdict === 'not_enough') || a.label.localeCompare(b.label))
}
