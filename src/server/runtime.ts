import { klaviyoClient } from '@/integrations/klaviyo/client'
import { klaviyoGateway } from '@/integrations/klaviyo/gateway'
import { demoGateway } from '@/integrations/messaging/demo'
import type { MessagingGateway } from '@/integrations/messaging/types'
import { routingProvider } from '@/integrations/routing/provider'
import { db } from './db'
import { visitorId } from './demo/visitors'
import { env } from './env'
import { closeDueDeals, type Site } from './services/deals'
import { drainOutbox } from './services/outbox'
import { queueReminders } from './services/reminders'
import { syncEngagement } from './services/sync'

export const site: Site = {
  // In the public demo a link also says whose copy it belongs to, so it works in another browser or on a phone.
  get appUrl() {
    return env.publicDemo ? `${env.appUrl}/v/${visitorId()}` : env.appUrl
  },
  authSecret: env.authSecret,
}
export const routing = routingProvider(env.openRouteServiceApiKey)

/** With a key, messages go to Klaviyo. Without one, everything is simulated on this machine. */
export const gateway: MessagingGateway = env.klaviyoApiKey
  ? klaviyoGateway(klaviyoClient(env.klaviyoApiKey), env.emailAllowlist)
  : demoGateway(db)

/** Reads responses and unsubscribes back from Klaviyo, so nobody has to press a button. The demo has nothing to fetch. */
export async function autoSync() {
  if (gateway.mode === 'live') await syncEngagement(db, gateway, routing)
}

const running = new Set<string>()

/** Settles deals past their cutoff, reminds people about blocks that close soon, then sends whatever is waiting. */
export async function tick() {
  const whose = env.publicDemo ? visitorId() : 'app'
  if (running.has(whose)) return
  running.add(whose)
  try {
    closeDueDeals(db, site)
    queueReminders(db, site)
    await drainOutbox(db, gateway)
  } finally {
    running.delete(whose)
  }
}
