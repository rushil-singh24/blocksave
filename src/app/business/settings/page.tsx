import type { Metadata } from 'next'
import { requireBusiness } from '@/server/auth'
import { SettingsForm } from './form'

export const metadata: Metadata = { title: 'Shop settings' }

export default async function SettingsPage() {
  const shop = await requireBusiness()
  return (
    <div className="max-w-3xl py-6">
      <h1 className="text-2xl sm:text-3xl">Shop settings</h1>
      <p className="mt-3 mb-8 max-w-[60ch] text-slate">
        Changes apply to your ranking and to blocks you open from now on. Blocks you already opened keep their
        prices.
      </p>
      <SettingsForm
        initial={{
          shopName: shop.name,
          service: shop.service,
          customService: shop.customService ?? '',
          setupMinutesSaved: String(shop.setupMinutesSaved),
          basePrice: String(shop.basePriceCents / 100),
          lowestPrice: String(shop.lowestPriceCents / 100),
          minutesPerJob: String(shop.minutesPerJob),
          crewCostPerHour: String(shop.crewCostPerHourCents / 100),
          homesPerDay: String(shop.homesPerDay),
          address: shop.baseAddress,
          zip: shop.serviceZip,
          radiusMiles: String(shop.serviceRadiusMiles),
        }}
      />
    </div>
  )
}
