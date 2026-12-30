import { eq, inArray } from 'drizzle-orm'
import { CONFIRM } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { consent, homeowner } from '../db/schema'
import { ALERT_CONSENT, UPDATES_CONSENT } from './consent-text'
import { enqueue, type Tx } from './queue'

const ASK_AGAIN_MS = 24 * 60 * 60_000

/** Records that people want no more email. From here on, only a confirmation from their own inbox can undo it. */
export function stopEmails(tx: Tx, homeownerIds: string[], textVersion: string, source: string, now: Date) {
  if (!homeownerIds.length) return
  tx.update(homeowner)
    .set({
      alertsOn: false,
      emailsStopped: true,
      pausedUntil: null,
      confirmAskedAt: null,
      confirmAlerts: false,
    })
    .where(inArray(homeowner.id, homeownerIds))
    .run()
  tx.insert(consent)
    .values(
      homeownerIds.map((homeownerId) => ({
        homeownerId,
        granted: false,
        textVersion,
        source,
        createdAt: now,
      })),
    )
    .run()
}

/**
 * Someone ticked a box for an address that stopped our emails. Anyone can type an address, so Klaviyo asks its owner,
 * at most once a day, and nothing is turned on until they answer.
 */
export function askToConfirm(tx: Tx, homeownerId: string, wants: { alerts: boolean }, now: Date) {
  const person = tx.select().from(homeowner).where(eq(homeowner.id, homeownerId)).get()!
  const askNow = !person.confirmAskedAt || now.getTime() - person.confirmAskedAt.getTime() > ASK_AGAIN_MS
  tx.update(homeowner)
    .set({ confirmAlerts: person.confirmAlerts || wants.alerts, ...(askNow ? { confirmAskedAt: now } : {}) })
    .where(eq(homeowner.id, homeownerId))
    .run()
  if (askNow)
    enqueue(
      tx,
      [{ id: `confirm:${homeownerId}:${now.getTime()}`, metric: CONFIRM, homeownerId, properties: {} }],
      now,
    )
}

/** Call only with proof that the owner of the inbox said yes. Turns on what was asked for and nothing else. */
export function confirmEmails(db: Db, homeownerId: string, now = new Date()) {
  db.transaction(
    (tx) => {
      const person = tx.select().from(homeowner).where(eq(homeowner.id, homeownerId)).get()
      if (!person?.emailsStopped || !person.confirmAskedAt) return
      tx.update(homeowner)
        .set({
          emailsStopped: false,
          alertsOn: person.confirmAlerts,
          confirmAskedAt: null,
          confirmAlerts: false,
        })
        .where(eq(homeowner.id, homeownerId))
        .run()
      tx.insert(consent)
        .values({
          homeownerId,
          granted: true,
          textVersion: (person.confirmAlerts ? ALERT_CONSENT : UPDATES_CONSENT).version,
          source: 'confirm-email',
          createdAt: now,
        })
        .run()
    },
    { behavior: 'immediate' },
  )
}
