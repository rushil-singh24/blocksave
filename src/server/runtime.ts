import { klaviyoClient } from '@/integrations/klaviyo/client'
import { klaviyoGateway } from '@/integrations/klaviyo/gateway'
import { demoGateway } from '@/integrations/messaging/demo'
import type { MessagingGateway } from '@/integrations/messaging/types'
import { routingProvider } from '@/integrations/routing/provider'
import { db } from './db'
import { env } from './env'
import { closeDueDeals, type Site } from './services/deals'
import { drainOutbox } from './services/outbox'
import { queueReminders } from './services/reminders'

export const site: Site = { appUrl: env.appUrl, authSecret: env.authSecret }
export const routing = routingProvider(env.openRouteServiceApiKey)

/** With a key, messages go to Klaviyo. Without one, everything is simulated on this machine. */
export const gateway: MessagingGateway = env.klaviyoApiKey ? klaviyoGateway(klaviyoClient(env.klaviyoApiKey), env.emailAllowlist) : demoGateway(db)

let running = false

/** Settles deals past their cutoff, reminds people about blocks that close soon, then sends whatever is waiting. */
export async function tick() {
  if (running) return
  running = true
  try {
    closeDueDeals(db, site)
    queueReminders(db, site)
    await drainOutbox(db, gateway)
  } finally {
    running = false
  }
}
