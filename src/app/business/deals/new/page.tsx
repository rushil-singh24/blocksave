import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { routing } from '@/server/runtime'
import { defaultCutoff } from '@/server/services/deals'
import { DEFAULT_MIN_HOMES, planningDate, upcomingWeeks } from '@/server/services/insights'
import { eligibleHomeowners } from '@/server/services/matching'
import { roundTrip } from '@/server/services/places'
import { DealBuilder } from './builder'

export const metadata: Metadata = { title: 'Open a block' }

export default async function NewDealPage({ searchParams }: { searchParams: Promise<{ area?: string; week?: string }> }) {
  const shop = await requireBusiness()
  const { area: areaId = '', week } = await searchParams
  const place = db.select().from(schema.area).where(eq(schema.area.id, areaId)).get()
  if (!place) redirect('/business')
  const drive = await roundTrip(db, routing, { lat: shop.baseLat, lon: shop.baseLon }, place)
  const serviceDate = upcomingWeeks(db, shop.id).find((w) => w.monday === week)?.workDay ?? planningDate(db, shop.id)
  return (
    <DealBuilder
      area={{ id: place.id, label: place.label }}
      costs={{ basePriceCents: shop.basePriceCents, lowestPriceCents: shop.lowestPriceCents, crewCostPerHourCents: shop.crewCostPerHourCents, roundTripMinutes: drive.minutes, hopMinutes: place.hopMinutes }}
      minutesPerJob={shop.minutesPerJob}
      isEstimate={drive.isEstimate}
      eligible={eligibleHomeowners(db, shop.service, serviceDate, place.id).length}
      defaults={{ serviceDate, cutoffDate: defaultCutoff(serviceDate), minHomes: DEFAULT_MIN_HOMES, maxHomes: Math.min(shop.homesPerDay, 12), customerShare: DEFAULT_CUSTOMER_SHARE }}
    />
  )
}
