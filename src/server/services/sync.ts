import { and, eq, gte, inArray } from 'drizzle-orm'
import { ALERT_FATIGUE } from '@/domain/config'
import { METRICS, type MessagingGateway } from '@/integrations/messaging/types'
import type { RoutingProvider } from '@/integrations/routing/provider'
import type { Db } from '../db/client'
import {
  account,
  business,
  consent,
  deal,
  engagement,
  homeowner,
  outbox,
  rankSnapshot,
  syncCursor,
} from '../db/schema'
import { confirmEmails, stopEmails } from './consent'
import { getInsights } from './insights'

const CURSOR = 'engagement'
/** An event keeps the time it happened, even if an outage delayed it, so each run looks back a day. Repeats are ignored by id. */
const OVERLAP_MS = 24 * 60 * 60_000

/** Reads engagement back and stores it by area and deal. Returns how many events were new. */
export async function syncEngagement(
  db: Db,
  gateway: MessagingGateway,
  provider: RoutingProvider,
  now = new Date(),
): Promise<number> {
  const cursor = db.select().from(syncCursor).where(eq(syncCursor.metric, CURSOR)).get()
  const since = cursor ? new Date(cursor.since.getTime() - OVERLAP_MS) : new Date(0)
  const [events, { fatigued, engaged }, { optedOut, confirmed }] = await Promise.all([
    gateway.readEngagement(since),
    gateway.readSegments(),
    gateway.readConsent(),
  ])

  const areaOf = new Map(
    db
      .select({ id: homeowner.id, areaId: homeowner.areaId })
      .from(homeowner)
      .all()
      .map((p) => [p.id, p.areaId]),
  )
  const all = db.select({ id: deal.id, slug: deal.slug }).from(deal).all()
  const deals = new Set(all.map((d) => d.id)),
    bySlug = new Map(all.map((d) => [d.slug, d.id]))
  const seen = new Set(
    db
      .select({ id: engagement.klaviyoEventId })
      .from(engagement)
      .all()
      .map((e) => e.id),
  )
  // Klaviyo keeps activity from before a local reset. Deals this database does not know are not its history.
  const fresh = events
    .filter(
      (e) =>
        areaOf.has(e.homeownerId) &&
        !seen.has(e.id) &&
        (!e.dealId || deals.has(e.dealId)) &&
        (!e.dealSlug || bySlug.has(e.dealSlug)),
    )
    .map((e) => ({ ...e, dealId: e.dealSlug ? bySlug.get(e.dealSlug)! : e.dealId }))

  // Remember where everything stood before this news, so the screen can explain what moved.
  // Sample companies have no login, so nobody would see theirs, and ranking them would use up drive time lookups.
  const standings = fresh.length
    ? await Promise.all(
        db
          .select()
          .from(business)
          .where(inArray(business.ownerId, db.select({ id: account.userId }).from(account)))
          .all()
          .map(async (b) => ({ businessId: b.id, areas: (await getInsights(db, provider, b, now)).areas })),
      )
    : []

  // Klaviyo's proof that the owner of the inbox said yes, given after we asked.
  for (const p of db.select().from(homeowner).where(eq(homeowner.emailsStopped, true)).all()) {
    const at = confirmed.get(p.id)
    if (at && p.confirmAskedAt && at > p.confirmAskedAt) confirmEmails(db, p.id, now)
  }
  // Someone who has just agreed again may still look unsubscribed until Klaviyo catches up.
  const justAgreed = new Set(
    db
      .select({ id: consent.homeownerId })
      .from(consent)
      .where(and(eq(consent.granted, true), gte(consent.createdAt, new Date(now.getTime() - 60 * 60_000))))
      .all()
      .map((c) => c.id),
  )
  const leaving = db
    .select({ id: homeowner.id })
    .from(homeowner)
    .where(eq(homeowner.emailsStopped, false))
    .all()
    .filter((p) => optedOut.has(p.id) && !justAgreed.has(p.id))
    .map((p) => p.id)

  // Klaviyo also remembers alerts from before a local reset. A simulated person is worn out only by alerts this database sent, so a demo
  // always starts the same way. For real people Klaviyo's word is final, whatever happened to this database.
  const alerts = new Map<string, number>()
  for (const e of db
    .select({ id: outbox.homeownerId })
    .from(outbox)
    .where(and(eq(outbox.metric, METRICS.crewNearby), eq(outbox.status, 'sent')))
    .all())
    alerts.set(e.id, (alerts.get(e.id) ?? 0) + 1)
  const simulated = new Set(
    db
      .select({ id: homeowner.id })
      .from(homeowner)
      .where(eq(homeowner.isSimulated, true))
      .all()
      .map((p) => p.id),
  )
  const wornOut = [...fatigued].filter(
    (id) => !simulated.has(id) || (alerts.get(id) ?? 0) >= ALERT_FATIGUE.received,
  )

  db.transaction(
    (tx) => {
      for (const { businessId, areas } of standings) {
        // Live responses trickle in and are read every few minutes. Comparing with the same standing for a day keeps "is now number 2" on screen.
        const isRecent =
          gateway.mode === 'live' &&
          tx
            .select({ id: rankSnapshot.areaId })
            .from(rankSnapshot)
            .where(
              and(
                eq(rankSnapshot.businessId, businessId),
                gte(rankSnapshot.takenAt, new Date(now.getTime() - OVERLAP_MS)),
              ),
            )
            .get()
        if (areas.length && !isRecent)
          tx.insert(rankSnapshot)
            .values(
              areas.map((a) => ({
                businessId,
                areaId: a.areaId,
                rank: a.rank,
                engaged: a.engaged,
                joined: a.joined,
                flyerScans: a.flyerScans,
                takenAt: now,
              })),
            )
            .run()
      }
      for (const e of fresh) {
        tx.insert(engagement)
          .values({
            klaviyoEventId: e.id,
            kind: e.kind,
            homeownerId: e.homeownerId,
            areaId: areaOf.get(e.homeownerId)!,
            dealId: e.dealId,
            channel: e.channel,
            occurredAt: e.occurredAt,
          })
          .onConflictDoNothing()
          .run()
      }
      tx.update(homeowner).set({ isFatigued: false, isEngaged: false }).run()
      if (wornOut.length)
        tx.update(homeowner).set({ isFatigued: true }).where(inArray(homeowner.id, wornOut)).run()
      if (engaged.size)
        tx.update(homeowner)
          .set({ isEngaged: true })
          .where(inArray(homeowner.id, [...engaged]))
          .run()
      stopEmails(tx, leaving, 'unsubscribe-link', 'klaviyo', now)
      tx.insert(syncCursor)
        .values({ metric: CURSOR, since: now, syncedAt: now })
        .onConflictDoUpdate({ target: syncCursor.metric, set: { since: now, syncedAt: now } })
        .run()
    },
    { behavior: 'immediate' },
  )
  return fresh.length
}
