import { and, desc, eq, gt, notLike } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { SiteHeader } from '@/components/site-header'
import { TIME_ZONE } from '@/domain/config'
import { previewEmail } from '@/integrations/klaviyo/emails'
import { CONFIRM, SUBSCRIBE, UNSUBSCRIBE } from '@/integrations/messaging/types'
import { currentUser } from '@/server/auth'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'

const STATUS = {
  pending: 'Waiting to send',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Failed',
  blocked: 'Blocked: address not approved',
} as const

/** Requests to Klaviyo about consent, which are not about any one block. */
const CHOICE: Partial<Record<string, string>> = {
  [SUBSCRIBE]: 'Agreed to emails',
  [UNSUBSCRIBE]: 'Stopped all emails',
  [CONFIRM]: 'Asked to confirm from their inbox',
}

export const metadata: Metadata = { title: 'Simulated messages' }

/** A window into the message log for people trying the demo. It shows personal links, so it exists only on a local address. */
export default async function OutboxPage() {
  if (!env.hasDemoTools) notFound()
  const user = await currentUser()
  const isDev = user?.role === 'homeowner'
  const isLive = env.mode === 'live'
  const now = new Date()
  const rows = db
    .select({
      event: schema.outbox,
      person: { name: schema.homeowner.name, userId: schema.homeowner.userId },
    })
    .from(schema.outbox)
    .innerJoin(schema.homeowner, eq(schema.homeowner.id, schema.outbox.homeownerId))
    .where(
      and(
        notLike(schema.outbox.id, 'seed:%'),
        eq(schema.homeowner.isSimulated, true),
        isDev ? eq(schema.homeowner.userId, user.id) : undefined,
      ),
    )
    .orderBy(gt(schema.outbox.occurredAt, now), desc(schema.outbox.occurredAt))
    .limit(100)
    .all()

  return (
    <>
      <SiteHeader links={[{ href: '/business', label: 'Maria’s business' }]} />
      <main id="main" className="mx-auto max-w-4xl px-5 pb-12 sm:px-8">
        <h1 className="py-6 text-2xl sm:text-3xl">
          {isDev ? 'Dev’s simulated messages' : 'Simulated messages'}
        </h1>
        <p className="max-w-[66ch] text-slate">
          {isLive
            ? 'Each row is an event sent to Klaviyo for a simulated person. They have no email address, so none of these were emailed.'
            : 'Each row is an event the app would send to Klaviyo. Nothing here was emailed to anyone.'}
        </p>
        <ul className="mt-6 border-t-2 border-asphalt">
          {rows.length === 0 && (
            <li className="py-6">
              Nothing yet. When Maria opens a block on Sherbrook Street, Dev’s alert appears here.
            </li>
          )}
          {rows.map(({ event, person }) => {
            const link = typeof event.properties.link === 'string' ? event.properties.link : null
            return (
              <li
                key={event.id}
                className="grid gap-x-6 gap-y-1 border-b border-curb py-4 sm:grid-cols-[11rem_1fr_auto]"
              >
                <strong className="font-sign text-lg">{event.metric}</strong>
                <span>
                  To {person.name}
                  {person.userId && !isDev ? ' (demo homeowner)' : ''}.{' '}
                  {CHOICE[event.metric] ?? String(event.properties.area_label)}
                  {link && (
                    <>
                      <br />
                      <a href={link} className="font-semibold text-sign underline underline-offset-4">
                        Open the link from this message
                      </a>
                    </>
                  )}
                  {previewEmail(event.metric, event.properties) && (
                    <>
                      <br />
                      <a
                        href={`/outbox/${encodeURIComponent(event.id)}`}
                        className="font-semibold text-sign underline underline-offset-4"
                      >
                        See the email
                      </a>
                    </>
                  )}
                </span>
                <span className="text-sm text-slate">
                  {event.occurredAt > now ? (
                    'Goes out a day later, if spots are left'
                  ) : (
                    <>
                      {event.status === 'sent'
                        ? isLive
                          ? 'In Klaviyo'
                          : 'Simulated send'
                        : STATUS[event.status]}
                      ,{' '}
                      {event.occurredAt.toLocaleTimeString('en-US', {
                        timeZone: TIME_ZONE,
                        timeStyle: 'short',
                      })}
                    </>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      </main>
    </>
  )
}
