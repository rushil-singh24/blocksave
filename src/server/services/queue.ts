import type { Metric, SUBSCRIBE, UNSUBSCRIBE, CONFIRM } from '@/integrations/messaging/types'
import type { Db } from '../db/client'
import { outbox } from '../db/schema'

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export interface NewEvent {
  /** Built from what happened, never random, so writing it twice is harmless. */
  id: string
  metric: Metric | typeof SUBSCRIBE | typeof UNSUBSCRIBE | typeof CONFIRM
  homeownerId: string
  dealId?: string
  properties: Record<string, unknown>
}

/** With a later `now`, an event waits until then. */
export function enqueue(tx: Tx | Db, events: NewEvent[], now = new Date()) {
  if (events.length)
    tx.insert(outbox)
      .values(events.map((e) => ({ ...e, occurredAt: now, nextAttemptAt: now })))
      .onConflictDoNothing()
      .run()
}
