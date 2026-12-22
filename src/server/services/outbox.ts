import { and, asc, eq, inArray, lte } from 'drizzle-orm'
import { EMAIL_METRICS, RetryLater, type MessagingGateway, type Metric } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { homeowner, outbox } from '../db/schema'

const LEASE_MS = 60_000
/** With 30-minute waits, this covers an outage of most of a day. */
const MAX_ATTEMPTS = 40
const BATCH = 25

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface NewEvent {
  /** Built from what happened, never random, so writing it twice is harmless. */
  id: string
  metric: Metric
  homeownerId: string
  dealId?: string
  properties: Record<string, unknown>
}

export function enqueue(tx: Tx | Db, events: NewEvent[], now = new Date()) {
  if (events.length) tx.insert(outbox).values(events.map((e) => ({ ...e, occurredAt: now, nextAttemptAt: now }))).onConflictDoNothing().run()
}

export const isAllowed = (email: string, allowlist: readonly string[]) => allowlist.includes(email.trim().toLowerCase())

export const backoffMs = (attempt: number) => Math.min(30 * 60_000, 2_000 * 2 ** (attempt - 1))

/** Sends everything that is due. A failure delays that event and never reaches the person who joined. */
export async function drainOutbox(db: Db, gateway: MessagingGateway, allowlist: readonly string[], now = () => new Date()) {
  const result = { sent: 0, blocked: 0, retrying: 0, failed: 0 }
  for (;;) {
    // Claim a batch. If this process dies, the lease runs out and the rows are picked up again.
    const batch = db.transaction((tx) => {
      const due = tx.select({ event: outbox, person: homeowner }).from(outbox).innerJoin(homeowner, eq(outbox.homeownerId, homeowner.id))
        .where(and(inArray(outbox.status, ['pending', 'sending']), lte(outbox.nextAttemptAt, now()))).orderBy(asc(outbox.occurredAt)).limit(BATCH).all()
      if (due.length) {
        tx.update(outbox).set({ status: 'sending', nextAttemptAt: new Date(now().getTime() + LEASE_MS) }).where(inArray(outbox.id, due.map((d) => d.event.id))).run()
      }
      return due
    }, { behavior: 'immediate' })
    if (!batch.length) return result

    for (const { event, person } of batch) {
      const save = (values: Partial<typeof outbox.$inferInsert>) => db.update(outbox).set(values).where(eq(outbox.id, event.id)).run()
      const metric = event.metric as Metric
      if (gateway.mode === 'live' && person.email && EMAIL_METRICS.includes(metric) && !isAllowed(person.email, allowlist)) {
        save({ status: 'blocked', lastError: 'Address is not on EMAIL_ALLOWLIST' })
        result.blocked++
        continue
      }
      const attempts = event.attempts + 1
      try {
        await gateway.send({ id: event.id, metric, person, properties: event.properties, occurredAt: event.occurredAt })
        save({ status: 'sent', attempts, sentAt: now(), lastError: null })
        result.sent++
      } catch (error) {
        const lastError = error instanceof Error ? error.message.slice(0, 300) : 'Unknown error'
        if (error instanceof RetryLater && attempts < MAX_ATTEMPTS) {
          save({ status: 'pending', attempts, lastError, nextAttemptAt: new Date(now().getTime() + Math.max(backoffMs(attempts), error.afterMs ?? 0)) })
          result.retrying++
        } else {
          save({ status: 'failed', attempts, lastError })
          result.failed++
        }
      }
    }
  }
}
