import { and, asc, eq, gte, lte } from 'drizzle-orm'
import { z } from 'zod'
import { localDate } from '@/domain/dates'
import type { Db } from '../db/client'
import { area, deal, job } from '../db/schema'
import type { Business } from './insights'
import { homeAddress, type Place } from './places'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time')

export const jobInput = z
  .object({
    customerName: z.string().trim().min(1, 'Enter the customer’s name').max(80, 'Use 80 characters or fewer'),
    address: z.string().trim().min(5, 'Enter the street address').max(200, 'That address is too long'),
    serviceDate: z.iso.date('Choose a date'),
    windowStart: time,
    windowEnd: time,
  })
  .refine((j) => j.windowEnd > j.windowStart, { path: ['windowEnd'], message: 'Must be after the start' })
  .refine((j) => j.serviceDate >= localDate(new Date()), {
    path: ['serviceDate'],
    message: 'Must be today or later',
  })

export type JobInput = z.output<typeof jobInput>
export type Job = typeof job.$inferSelect

/** Work booked outside BlockSave. The customer's details stay in this database and never go to Klaviyo. */
export function addJob(db: Db, shop: Business, input: JobInput, place: Place): Job {
  return db
    .insert(job)
    .values({
      businessId: shop.id,
      customerName: input.customerName,
      address: homeAddress(place.matchedAddress, input.address),
      lat: place.lat,
      lon: place.lon,
      areaId: place.areaId,
      serviceDate: input.serviceDate,
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      isSimulated: shop.isSimulated,
    })
    .returning()
    .get()
}

export const ownJob = (db: Db, businessId: string, jobId: string) =>
  db
    .select()
    .from(job)
    .where(and(eq(job.id, jobId), eq(job.businessId, businessId)))
    .get()

/** A job with a block stays, because homes have joined around it. */
export function removeJob(db: Db, businessId: string, jobId: string): boolean {
  const own = ownJob(db, businessId, jobId)
  if (!own || own.dealId) return false
  return db.delete(job).where(eq(job.id, own.id)).run().changes === 1
}

/** Everything on the owner's calendar between two dates. A job with a block is listed once, as the block. */
export function calendarFor(db: Db, businessId: string, from: string, to: string) {
  const jobs = db
    .select({ job, label: area.label })
    .from(job)
    .innerJoin(area, eq(area.id, job.areaId))
    .where(and(eq(job.businessId, businessId), gte(job.serviceDate, from), lte(job.serviceDate, to)))
    .orderBy(asc(job.serviceDate), asc(job.windowStart))
    .all()
  const blocks = db
    .select({ deal, label: area.label })
    .from(deal)
    .innerJoin(area, eq(area.id, deal.areaId))
    .where(and(eq(deal.businessId, businessId), gte(deal.serviceDate, from), lte(deal.serviceDate, to)))
    .orderBy(asc(deal.serviceDate), asc(deal.windowStart))
    .all()
  // If a block did not fill, the customer's own job still happens.
  const covered = new Set(
    blocks.filter((b) => !['not_filled', 'cancelled'].includes(b.deal.state)).map((b) => b.deal.id),
  )
  return { blocks, jobs: jobs.filter((j) => !j.job.dealId || !covered.has(j.job.dealId)) }
}
