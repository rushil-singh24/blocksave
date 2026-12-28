import { and, count, eq } from 'drizzle-orm'
import { z } from 'zod'
import { PAPER } from '@/domain/config'
import type { Db } from '../db/client'
import { area, deal, flyerBatch, visit } from '../db/schema'
import type { Site } from './deals'

export const MAX_HANDED_OUT = 5_000

/** Digits only, so an empty box, "1e3" and "12.5" are refused instead of guessed at. */
export const handedOutInput = z.string().trim().regex(/^\d+$/, 'Enter a whole number, such as 150').transform(Number)
  .pipe(z.number().max(MAX_HANDED_OUT, `Enter ${MAX_HANDED_OUT.toLocaleString('en-US')} or fewer`))

export const suggestedFlyers = (homes: number) => Math.ceil((homes * PAPER.flyersPerHome) / PAPER.step) * PAPER.step

export const flyerUrl = (site: Pick<Site, 'appUrl'>, code: string) => `${site.appUrl}/f/${code}`

/** A loopback address means "this device", so a phone that scans it looks for the app on itself. */
export const opensOnPhones = (appUrl: string) => !/^(localhost|127\..*|\[::1\])$/.test(new URL(appUrl).hostname)

/** Everything the flyer screen needs, only if this business owns the deal. */
export function ownFlyer(db: Db, businessId: string, dealId: string) {
  const found = db.select({ deal, place: { label: area.label, homes: area.homes }, batch: flyerBatch }).from(deal)
    .innerJoin(area, eq(area.id, deal.areaId))
    .innerJoin(flyerBatch, and(eq(flyerBatch.dealId, deal.id), eq(flyerBatch.areaId, deal.areaId)))
    .where(and(eq(deal.id, dealId), eq(deal.businessId, businessId))).get()
  if (!found) return null
  const scans = db.select({ n: count() }).from(visit)
    .where(and(eq(visit.dealId, dealId), eq(visit.areaId, found.batch.areaId), eq(visit.channel, 'flyer'))).get()!.n
  return { ...found, scans }
}

/** Replaces the total. Returns false when the deal belongs to someone else. */
export function saveHandedOut(db: Db, businessId: string, dealId: string, handedOut: number): boolean {
  const own = ownFlyer(db, businessId, dealId)
  if (!own) return false
  db.update(flyerBatch).set({ handedOut }).where(eq(flyerBatch.id, own.batch.id)).run()
  return true
}
