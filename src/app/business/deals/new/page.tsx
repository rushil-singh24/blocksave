import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { firstBlockDay, isDay, localDate, suggestedCutoff } from '@/domain/dates'
import { hideSmall } from '@/domain/reach'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { routing } from '@/server/runtime'
import { MAX_EXTRA_AREAS } from '@/server/services/deals'
import { DEFAULT_MIN_HOMES, nearbyAreas, planningDate } from '@/server/services/insights'
import { ownJob } from '@/server/services/jobs'
import { eligibleHomeowners } from '@/server/services/matching'
import { normalizeAddress, roundTrip } from '@/server/services/places'
import { DealBuilder } from './builder'

export const metadata: Metadata = { title: 'Open a block' }

export default async function NewDealPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; job?: string; date?: string }>
}) {
  const shop = await requireBusiness()
  const query = await searchParams
  const job = query.job ? ownJob(db, shop.id, query.job) : undefined
  if (query.job && !job) redirect('/business')
  if (job?.dealId) redirect(`/business/deals/${job.dealId}`)
  const today = localDate(new Date()),
    earliest = firstBlockDay(today)
  // The calendar explains why a day this close cannot have a block.
  if (job && job.serviceDate < earliest) redirect(`/business?date=${job.serviceDate}`)

  const place = db
    .select()
    .from(schema.area)
    .where(eq(schema.area.id, job?.areaId ?? query.area ?? ''))
    .get()
  if (!place) redirect('/business')
  const serviceDate =
    job?.serviceDate ??
    (isDay(query.date) && query.date! >= earliest ? query.date! : planningDate(db, shop.id))
  const drive = await roundTrip(db, routing, { lat: shop.baseLat, lon: shop.baseLon }, place)

  // Publishing skips the customer's own home, so this count does too.
  const jobHome = job && normalizeAddress(job.address)
  const alertsIn = (areaId: string) =>
    hideSmall(
      eligibleHomeowners(db, shop.service, serviceDate, areaId).filter(
        (p) => normalizeAddress(p.address) !== jobHome,
      ).length,
    )
  const forBuilder = (a: typeof place, driveMinutes: number) => ({
    id: a.id,
    label: a.label,
    homes: a.homes,
    center: { lat: a.lat, lon: a.lon },
    hopMinutes: a.hopMinutes,
    boundary: a.boundary,
    driveMinutes,
    people: alertsIn(a.id),
  })

  return (
    <DealBuilder
      key={job?.id ?? place.id}
      job={job && { id: job.id, customerName: job.customerName, lat: job.lat, lon: job.lon }}
      main={forBuilder(place, 0)}
      nearby={nearbyAreas(db, shop, place).map((a) => forBuilder(a, a.driveMinutes))}
      costs={{
        basePriceCents: shop.basePriceCents,
        lowestPriceCents: shop.lowestPriceCents,
        crewCostPerHourCents: shop.crewCostPerHourCents,
        setupMinutesSaved: shop.setupMinutesSaved,
        roundTripMinutes: drive.minutes,
      }}
      minutesPerJob={shop.minutesPerJob}
      isEstimate={drive.isEstimate}
      serviceDate={serviceDate}
      earliest={earliest}
      today={today}
      maxExtra={MAX_EXTRA_AREAS}
      defaults={{
        cutoffDate: suggestedCutoff(serviceDate, today),
        windowStart: job?.windowStart ?? '09:00',
        windowEnd: job ? laterOf(job.windowEnd, '16:00') : '16:00',
        minHomes: job ? 2 : DEFAULT_MIN_HOMES,
        maxHomes: Math.min(shop.homesPerDay, 12),
        customerShare: DEFAULT_CUSTOMER_SHARE,
      }}
    />
  )
}

/** The customer's own window is for one home. A block needs the rest of the day. */
const laterOf = (a: string, b: string) => (a > b ? a : b)
