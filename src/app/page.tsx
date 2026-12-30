import Link from 'next/link'
import { buttonClass } from '@/components/button'
import { SiteHeader } from '@/components/site-header'
import { DEFAULT_CUSTOMER_SHARE } from '@/domain/config'
import { priceTable } from '@/domain/pricing'
import { StartTour } from '@/components/tour'
import { currentUser } from '@/server/auth'
import { env } from '@/server/env'
import { tryAsAction } from './sign-in/actions'
import { ExampleBlock } from './example-block'

/** The same business and street as the demo, so the prices here match what visitors see there. */
const examplePrices = priceTable(8, {
  basePriceCents: 18900,
  lowestPriceCents: 10900,
  crewCostPerHourCents: 13000,
  setupMinutesSaved: 5,
  minutesPerJob: 40,
  roundTripMinutes: 55,
  hopMinutes: 2.2,
  customerShare: DEFAULT_CUSTOMER_SHARE,
})

/** In the order it happens. Each step says what both sides do. */
const STEPS = [
  {
    title: 'A crew has a job on your street',
    text: 'The business opens a block around it: one day, one trip, and a price that drops as homes join.',
  },
  {
    title: 'Neighbors join',
    text: 'If you asked for alerts, you get an email. Others find a flyer at the door. You see the price now, and the price if more homes join.',
  },
  {
    title: 'Everyone pays less',
    text: 'The crew drives and sets up once. Every home pays the same lower price, straight to the business, after the work is done.',
  },
]

export default async function HomePage() {
  const user = await currentUser()
  return (
    <>
      <SiteHeader
        tagline
        links={[
          user
            ? { href: user.role === 'business' ? '/business' : '/home', label: 'Go to your page' }
            : { href: '/sign-in', label: 'Sign in' },
        ]}
      />
      <main id="main" className="mx-auto max-w-6xl px-5 pb-12 sm:px-8">
        <h1 className="mt-8 max-w-[18ch] text-3xl font-black sm:mt-12 sm:text-4xl">
          Get a better price when a crew is already on your street
        </h1>
        <p className="mt-5 max-w-[56ch] text-lg text-slate">
          One trip to your street costs a crew less than five trips across town. When neighbors book the same
          day, everyone shares the savings.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/signup" className={buttonClass('main')}>
            Get alerts for my street
          </Link>
          <Link href="/start" className={buttonClass()}>
            I run a home service crew
          </Link>
        </div>
        {env.mode === 'demo' && env.hasDemoTools && <StartTour tryAs={tryAsAction} />}
        <div className="mt-10">
          <ExampleBlock prices={examplePrices} />
        </div>

        <section className="mt-14">
          <h2 className="text-2xl">How it works</h2>
          <ol className="mt-4 grid border-t-2 border-asphalt md:grid-cols-3 md:gap-x-10">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="grid grid-cols-[2.25rem_1fr] border-b border-curb py-5 md:border-0"
              >
                <span aria-hidden="true" className="font-sign text-2xl leading-none font-black text-sign">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-lg leading-tight">{step.title}</h3>
                  <p className="mt-1 text-slate">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <div className="mt-10 grid gap-x-10 gap-y-8 border-t-2 border-asphalt pt-6 md:grid-cols-2">
          <section>
            <h2 className="text-xl">For homeowners</h2>
            <p className="mt-2 max-w-[52ch]">
              Joining is free, and you can leave before the deadline. Only the business you join sees your
              address.
            </p>
            <Link
              href="/signup"
              className="mt-2 inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
            >
              Sign up for your street
            </Link>
          </section>
          <section>
            <h2 className="text-xl">For home service businesses</h2>
            <p className="mt-2 max-w-[52ch]">
              Put a job on your calendar, choose who hears about it and set your prices. BlockSave ranks the
              neighborhoods that respond, so you know where to go next.
            </p>
            <Link
              href="/start"
              className="mt-2 inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
            >
              Set up your shop
            </Link>
          </section>
        </div>
      </main>
    </>
  )
}
