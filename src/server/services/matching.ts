import { and, between, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { weekOf } from '@/domain/dates'
import type { Db } from '../db/client'
import { deal, dealJoin, homeowner, homeownerService } from '../db/schema'

/** Opted in, wants this service, not paused, not fatigued and not already booked that week. */
export function eligibleHomeowners(db: Db, service: string, serviceDate: string, areaId?: string, now = new Date()) {
  const week = weekOf(serviceDate)
  const booked = new Set(
    db.select({ id: dealJoin.homeownerId }).from(dealJoin).innerJoin(deal, eq(deal.id, dealJoin.dealId))
      .where(and(isNotNull(dealJoin.homeownerId), isNull(dealJoin.cancelledAt), inArray(deal.state, ['open', 'confirmed', 'completed']), between(deal.serviceDate, week.start, week.end)))
      .all().map((r) => r.id),
  )
  return db.select({ person: homeowner }).from(homeowner).innerJoin(homeownerService, eq(homeownerService.homeownerId, homeowner.id))
    .where(and(eq(homeowner.alertsOn, true), eq(homeowner.isFatigued, false), eq(homeownerService.service, service), areaId ? eq(homeowner.areaId, areaId) : undefined))
    .all().map((r) => r.person)
    .filter((p) => !booked.has(p.id) && !(p.pausedUntil && p.pausedUntil > now))
}
