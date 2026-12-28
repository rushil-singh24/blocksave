import Link from 'next/link'
import { buttonClass } from '@/components/button'
import { SiteHeader } from '@/components/site-header'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { priceTable } from '@/domain/pricing'
import { currentUser } from '@/server/auth'
import { ExampleBlock } from './example-block'

const examplePrices = priceTable(6, {
  basePriceCents: 18900, lowestPriceCents: 11900, crewCostPerHourCents: 13000,
  roundTripMinutes: 50, hopMinutes: 3, customerShare: DEFAULT_CUSTOMER_SHARE,
})

export default async function HomePage() {
  const user = await currentUser()
  return (
    <>
      <SiteHeader tagline links={[user ? { href: user.role === 'business' ? '/business' : '/home', label: 'Go to your page' } : { href: '/sign-in', label: 'Sign in' }]} />
      <main className="mx-auto max-w-6xl px-5 pb-12 sm:px-8">
        <h1 className="mt-10 max-w-[18ch] text-3xl font-black sm:mt-14 sm:text-4xl">Get a better price when a crew is already on your street</h1>
        <p className="mt-5 max-w-[56ch] text-lg text-slate">
          One trip to your street costs a crew less than five trips across town. When neighbors book the same day, everyone shares the savings.
        </p>
        <Link href="/signup" className={`mt-6 ${buttonClass('main')}`}>Get alerts for my street</Link>
        <div className="mt-12"><ExampleBlock prices={examplePrices} /></div>
        <p className="mt-12 border-t-2 border-curb pt-6">
          Run a home service crew? <Link href="/sign-in" className="font-semibold text-sign underline underline-offset-4">See which neighborhood to visit next</Link>
        </p>
      </main>
    </>
  )
}
