import { and, count, eq } from 'drizzle-orm'
import { z } from 'zod'
import { PAPER, PRIVACY_FLOOR } from '@/domain/config'
import type { Db } from '../db/client'
import { deal, flyerBatch, homeowner, visit } from '../db/schema'
import { areasOf, type Site } from './deals'

export const MAX_HANDED_OUT = 5_000

/** Digits only, so an empty box, "1e3" and "12.5" are refused instead of guessed at. */
export const handedOutInput = z
  .string()
  .trim()
  .regex(/^\d+$/, 'Enter a whole number, such as 150')
  .transform(Number)
  .pipe(z.number().max(MAX_HANDED_OUT, `Enter ${MAX_HANDED_OUT.toLocaleString('en-US')} or fewer`))

export const suggestedFlyers = (homes: number) =>
  Math.ceil((homes * PAPER.flyersPerHome) / PAPER.step) * PAPER.step

export const flyerUrl = (site: Pick<Site, 'appUrl'>, code: string) => `${site.appUrl}/f/${code}`

/** A loopback address means "this device", so a phone that scans it looks for the app on itself. */
export const opensOnPhones = (appUrl: string) =>
  !/^(localhost|127\..*|\[::1\])$/.test(new URL(appUrl).hostname)

/**
 * Everything the flyer screen needs, only if this business owns the deal and the deal covers that neighborhood.
 * Each neighborhood has its own code, so its scans and paper are counted apart. Without `areaId` it is the deal's own.
 */
export function ownFlyer(db: Db, businessId: string, dealId: string, areaId?: string) {
  const own = db
    .select()
    .from(deal)
    .where(and(eq(deal.id, dealId), eq(deal.businessId, businessId)))
    .get()
  if (!own) return null
  const areas = areasOf(db, own)
  const place = areas.find((a) => a.id === (areaId ?? own.areaId))
  if (!place) return null
  const batch = db.select().from(flyerBatch).where(eq(flyerBatch.code, place.code)).get()!
  const scans = db
    .select({ n: count() })
    .from(visit)
    .where(and(eq(visit.dealId, dealId), eq(visit.areaId, place.id), eq(visit.channel, 'flyer')))
    .get()!.n
  return { deal: own, place, batch, scans, areas }
}

/** Replaces the total. Returns false when the deal belongs to someone else or does not cover that neighborhood. */
export function saveHandedOut(
  db: Db,
  businessId: string,
  dealId: string,
  handedOut: number,
  areaId?: string,
): boolean {
  const own = ownFlyer(db, businessId, dealId, areaId)
  if (!own) return false
  db.update(flyerBatch).set({ handedOut }).where(eq(flyerBatch.id, own.batch.id)).run()
  return true
}

/** People here who get alerts. Null below the privacy floor, so a small count never leaves the server. */
export function signedUpIn(db: Db, areaId: string): number | null {
  const { n } = db
    .select({ n: count() })
    .from(homeowner)
    .where(and(eq(homeowner.areaId, areaId), eq(homeowner.alertsOn, true)))
    .get()!
  return n < PRIVACY_FLOOR ? null : n
}
