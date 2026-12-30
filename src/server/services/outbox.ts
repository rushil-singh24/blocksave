import { and, asc, eq, inArray, lte, notInArray, or, sql } from 'drizzle-orm'
import {
  CONFIRM,
  METRICS,
  NotAllowed,
  OptedOut,
  RetryLater,
  SUBSCRIBE,
  UNSUBSCRIBE,
  type MessagingGateway,
  type Metric,
  type Person,
} from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { area, homeowner, homeownerService, outbox } from '../db/schema'
import { askToConfirm, stopEmails } from './consent'
import { remindable } from './matching'
import type { Tx } from './queue'

const LEASE_MS = 60_000
/** With 30-minute waits, this covers an outage of most of a day. */
const MAX_ATTEMPTS = 40
const BATCH = 25
/** Subscribing clears earlier unsubscribes, so an old request is dropped instead of retried. */
const SUBSCRIBE_WITHIN_MS = 60 * 60_000

export { enqueue, type NewEvent, type Tx } from './queue'

export const backoffMs = (attempt: number) => Math.min(30 * 60_000, 2_000 * 2 ** (attempt - 1))

export function personFor(db: Db, row: typeof homeowner.$inferSelect): Person {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    areaId: row.areaId,
    signupSource: row.signupSource,
    isSimulated: row.isSimulated,
    areaLabel: db.select({ label: area.label }).from(area).where(eq(area.id, row.areaId)).get()?.label ?? '',
    services: db
      .select()
      .from(homeownerService)
      .where(eq(homeownerService.homeownerId, row.id))
      .all()
      .map((s) => s.service),
  }
}

const CHOICES = [SUBSCRIBE, UNSUBSCRIBE]

/** True when the same person has made a later choice. `rowid` is the order of writing, which holds even if the clock is changed. */
const isReplaced = sql`exists (select 1 from outbox as newer where newer.homeowner_id = ${outbox.homeownerId} and newer.metric in ${CHOICES} and newer.rowid > "outbox".rowid)`

/**
 * A flow drops people who are not subscribed yet, so someone's events wait until their choice has gone through.
 * A choice waits only for an earlier one that is on its way to Klaviyo right now, so the two cannot arrive in the wrong order.
 */
const isTheirTurn = (now: Date) => {
  const unsettled = sql`select 1 from outbox as waiting where waiting.homeowner_id = ${outbox.homeownerId} and waiting.metric in ${CHOICES}`
  return or(
    and(
      notInArray(outbox.metric, CHOICES),
      sql`not exists (${unsettled} and waiting.status in ('pending', 'sending'))`,
    ),
    and(
      inArray(outbox.metric, CHOICES),
      sql`not exists (${unsettled} and waiting.status = 'sending' and waiting.next_attempt_at > ${now.getTime()})`,
    ),
  )
}

/** Waiting, or left behind by a process that died while sending. */
const isReady = (now: Date) =>
  or(eq(outbox.status, 'pending'), and(eq(outbox.status, 'sending'), lte(outbox.nextAttemptAt, now)))

/** Alerts and reminders can wait, for a first look or an outage. Those whose reader has joined, or whose block has filled or closed, are dropped. */
function dropOldAlerts(tx: Tx, now: Date) {
  const ready = tx
    .select({ id: outbox.id, dealId: outbox.dealId, homeownerId: outbox.homeownerId })
    .from(outbox)
    .where(
      and(
        inArray(outbox.metric, [METRICS.crewNearby, METRICS.closingSoon]),
        isReady(now),
        lte(outbox.nextAttemptAt, now),
      ),
    )
    .all()
  const allowed = new Map(
    [...new Set(ready.map((r) => r.dealId!))].map((id) => [
      id,
      new Set(remindable(tx, id, now).map((p) => p.id)),
    ]),
  )
  const old = ready.filter((r) => !allowed.get(r.dealId!)!.has(r.homeownerId)).map((r) => r.id)
  if (old.length) tx.delete(outbox).where(inArray(outbox.id, old)).run()
}

/** Sends everything that is due. A failure delays that event and never reaches the person who joined. */
export async function drainOutbox(db: Db, gateway: MessagingGateway, now = () => new Date()) {
  const result = { sent: 0, blocked: 0, retrying: 0, failed: 0 }
  for (;;) {
    // Claim a batch. If this process dies, the lease runs out and the rows are picked up again.
    const batch = db.transaction(
      (tx) => {
        // Only the latest choice counts. The consent table keeps the full history.
        tx.delete(outbox)
          .where(and(inArray(outbox.metric, CHOICES), isReady(now()), isReplaced))
          .run()
        dropOldAlerts(tx, now())
        const due = tx
          .select({ event: outbox, person: homeowner })
          .from(outbox)
          .innerJoin(homeowner, eq(outbox.homeownerId, homeowner.id))
          .where(
            and(
              inArray(outbox.status, ['pending', 'sending']),
              lte(outbox.nextAttemptAt, now()),
              isTheirTurn(now()),
            ),
          )
          .orderBy(asc(outbox.occurredAt))
          .limit(BATCH)
          .all()
        if (due.length) {
          tx.update(outbox)
            .set({ status: 'sending', nextAttemptAt: new Date(now().getTime() + LEASE_MS) })
            .where(
              inArray(
                outbox.id,
                due.map((d) => d.event.id),
              ),
            )
            .run()
        }
        return due
      },
      { behavior: 'immediate' },
    )
    if (!batch.length) return result

    await Promise.all(
      batch.map(async ({ event, person }) => {
        const save = (values: Partial<typeof outbox.$inferInsert>) =>
          db.update(outbox).set(values).where(eq(outbox.id, event.id)).run()
        const attempts = event.attempts + 1
        try {
          const recipient = personFor(db, person)
          if (event.metric === UNSUBSCRIBE) await gateway.unsubscribe(recipient)
          else if (event.metric === CONFIRM) await gateway.askToConfirm(recipient)
          else if (event.metric !== SUBSCRIBE)
            await gateway.send({
              id: event.id,
              metric: event.metric as Metric,
              person: recipient,
              dealId: event.dealId,
              properties: person.emailsStopped ? { ...event.properties, email_ok: false } : event.properties,
              occurredAt: event.occurredAt,
            })
          else if (now().getTime() - event.occurredAt.getTime() > SUBSCRIBE_WITHIN_MS)
            throw new Error('Too late to act on this consent. Ask the person again.')
          else await gateway.subscribe(recipient)
          save({ status: 'sent', attempts, sentAt: now(), lastError: null })
          result.sent++
        } catch (error) {
          const lastError = error instanceof Error ? error.message.slice(0, 300) : 'Unknown error'
          const retryAt = (afterMs = 0) => new Date(now().getTime() + Math.max(backoffMs(attempts), afterMs))
          if (event.metric === UNSUBSCRIBE) {
            // Someone asked us to stop, so this is tried until it works, whatever went wrong.
            save({
              status: 'pending',
              attempts,
              lastError,
              nextAttemptAt: retryAt(error instanceof RetryLater ? error.afterMs : 0),
            })
            result.retrying++
          } else if (error instanceof OptedOut) {
            // They unsubscribed in Klaviyo and we had not read that yet, so this sign-up needs their confirmation.
            db.transaction(
              (tx) => {
                stopEmails(tx, [person.id], 'unsubscribe-link', 'klaviyo', now())
                askToConfirm(tx, person.id, { alerts: person.alertsOn }, now())
                tx.update(outbox)
                  .set({ status: 'failed', attempts, lastError })
                  .where(eq(outbox.id, event.id))
                  .run()
              },
              { behavior: 'immediate' },
            )
            result.failed++
          } else if (error instanceof NotAllowed) {
            save({ status: 'blocked', attempts, lastError })
            result.blocked++
          } else if (error instanceof RetryLater && attempts < MAX_ATTEMPTS) {
            save({ status: 'pending', attempts, lastError, nextAttemptAt: retryAt(error.afterMs) })
            result.retrying++
          } else {
            save({ status: 'failed', attempts, lastError })
            result.failed++
          }
        }
      }),
    )
  }
}
