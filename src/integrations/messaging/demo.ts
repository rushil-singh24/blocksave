import { and, eq, gte, inArray, isNotNull } from 'drizzle-orm'
import { ALERT_FATIGUE } from '@/domain/config'
import type { Db } from '@/server/db/client'
import { outbox, visit } from '@/server/db/schema'
import { METRICS, type EngagementEvent, type EngagementKind, type MessagingGateway } from './types'

const KIND: Partial<Record<string, EngagementKind>> = {
  [METRICS.crewNearby]: 'received',
  [METRICS.dealViewed]: 'viewed',
  [METRICS.dealJoined]: 'joined',
  [METRICS.flyerScanned]: 'scanned',
}

/** Stands in for Klaviyo when there is no key. Sent outbox rows are the event log, and nothing leaves this machine. */
export function demoGateway(db: Db): MessagingGateway {
  const readEngagement = async (since: Date): Promise<EngagementEvent[]> => {
    const sent = db.select().from(outbox)
      .where(and(eq(outbox.status, 'sent'), gte(outbox.sentAt, since), inArray(outbox.metric, Object.keys(KIND)))).all()
    const clicks = db.select().from(visit)
      .where(and(eq(visit.channel, 'email'), isNotNull(visit.homeownerId), gte(visit.createdAt, since))).all()
    return [
      ...sent.map((e) => ({
        id: e.id, kind: KIND[e.metric]!, homeownerId: e.homeownerId, dealId: e.dealId, occurredAt: e.occurredAt,
        channel: (e.properties.source as EngagementEvent['channel'] | undefined) ?? 'email',
      })),
      ...clicks.map((v) => ({ id: `click:${v.id}`, kind: 'clicked' as const, homeownerId: v.homeownerId!, dealId: v.dealId, channel: 'email' as const, occurredAt: v.createdAt })),
    ]
  }
  return {
    mode: 'demo',
    send: async () => {},
    readEngagement,
    async readFatigued() {
      const events = await readEngagement(new Date(Date.now() - ALERT_FATIGUE.days * 86_400_000))
      const received = new Map<string, number>()
      const clicked = new Set<string>()
      for (const e of events) {
        if (e.kind === 'received') received.set(e.homeownerId, (received.get(e.homeownerId) ?? 0) + 1)
        if (e.kind === 'clicked') clicked.add(e.homeownerId)
      }
      return new Set([...received].filter(([id, n]) => n >= ALERT_FATIGUE.received && !clicked.has(id)).map(([id]) => id))
    },
  }
}
