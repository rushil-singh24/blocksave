import { and, between, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { weekOf } from '@/domain/dates'
import type { Db } from '../db/client'
import { business, deal, dealJoin, homeowner, homeownerService } from '../db/schema'
import type { Tx } from './outbox'
import { normalizeAddress } from './places'

/** Opted in, wants this service, not paused, not fatigued and not already booked that week. */
export function eligibleHomeowners(
  db: Db | Tx,
  service: string,
  serviceDate: string,
  areaId?: string,
  now = new Date(),
) {
  const week = weekOf(serviceDate)
  const booked = new Set(
    db
      .select({ id: dealJoin.homeownerId })
      .from(dealJoin)
      .innerJoin(deal, eq(deal.id, dealJoin.dealId))
      .where(
        and(
          isNotNull(dealJoin.homeownerId),
          isNull(dealJoin.cancelledAt),
          inArray(deal.state, ['open', 'confirmed', 'completed']),
          between(deal.serviceDate, week.start, week.end),
        ),
      )
      .all()
      .map((r) => r.id),
  )
  return db
    .select({ person: homeowner })
    .from(homeowner)
    .innerJoin(homeownerService, eq(homeownerService.homeownerId, homeowner.id))
    .where(
      and(
        eq(homeowner.alertsOn, true),
        eq(homeowner.isFatigued, false),
        eq(homeownerService.service, service),
        areaId ? eq(homeowner.areaId, areaId) : undefined,
      ),
    )
    .all()
    .map((r) => r.person)
    .filter((p) => !booked.has(p.id) && !(p.pausedUntil && p.pausedUntil > now))
}

/**
 * Who may be reminded about a block right now: the alert rules again, without anyone whose home is on it or has left it.
 * Empty once the block is full or closed.
 */
export function remindable(db: Db | Tx, dealId: string, now = new Date()) {
  const found = db
    .select({ deal, service: business.service })
    .from(deal)
    .innerJoin(business, eq(business.id, deal.businessId))
    .where(eq(deal.id, dealId))
    .get()
  if (found?.deal.state !== 'open' || found.deal.cutoffAt <= now) return []
  const joins = db
    .select({
      homeownerId: dealJoin.homeownerId,
      homeKey: dealJoin.homeKey,
      cancelledAt: dealJoin.cancelledAt,
    })
    .from(dealJoin)
    .where(eq(dealJoin.dealId, dealId))
    .all()
  if (joins.filter((j) => !j.cancelledAt).length >= found.deal.maxHomes) return []
  const people = new Set(joins.map((j) => j.homeownerId)),
    homes = new Set(joins.map((j) => j.homeKey))
  return eligibleHomeowners(db, found.service, found.deal.serviceDate, undefined, now).filter(
    (p) => !people.has(p.id) && !homes.has(normalizeAddress(p.address)),
  )
}
