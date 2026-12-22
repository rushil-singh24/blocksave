import { Logo } from '@/components/logo'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { priceTable } from '@/domain/pricing'
import { ExampleBlock } from './example-block'

const examplePrices = priceTable(6, {
  basePriceCents: 18900, lowestPriceCents: 11900, crewCostPerHourCents: 13000,
  roundTripMinutes: 50, hopMinutes: 3, customerShare: DEFAULT_CUSTOMER_SHARE,
})

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-6 sm:px-8 sm:py-8">
      <Logo tagline />
      <h1 className="mt-14 max-w-[18ch] text-3xl font-black sm:mt-20 sm:text-4xl">Get a better price when a crew is already on your street</h1>
      <p className="mt-5 max-w-[56ch] text-lg text-slate">
        One trip to your street costs a crew less than five trips across town. When neighbors book the same day, everyone shares the savings.
      </p>
      <div className="mt-14"><ExampleBlock prices={examplePrices} /></div>
    </main>
  )
}
