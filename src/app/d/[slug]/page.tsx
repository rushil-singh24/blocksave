import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Button } from '@/components/button'
import { money, plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { SiteHeader } from '@/components/site-header'
import { StreetStrip } from '@/components/street-strip'
import { TIME_ZONE } from '@/domain/config'
import { showDate, showTime } from '@/domain/dates'
import { describeOffer, minimumWords } from '@/domain/offer'
import { serviceName } from '@/domain/services'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { site } from '@/server/runtime'
import { activeJoins, areasOf, dealUrl, pricesFor } from '@/server/services/deals'
import { joinByLink } from '@/server/services/homeowners'
import { ALERT_CONSENT, UPDATES_CONSENT } from '@/server/services/joins'
import { readLinkToken } from '@/server/services/links'
import { flyerFor } from '@/server/services/visits'
import { leaveAction } from './actions'
import { JoinForm } from './join-form'
import { PriceList } from './price-list'
import { ShowTop } from './show-top'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ h?: string; j?: string; c?: string; via?: string; left?: string }>
}

const load = cache((slug: string) =>
  db.select({ deal: schema.deal, shop: { name: schema.business.name, service: schema.business.service, customService: schema.business.customService }, label: schema.area.label }).from(schema.deal)
    .innerJoin(schema.business, eq(schema.business.id, schema.deal.businessId)).innerJoin(schema.area, eq(schema.area.id, schema.deal.areaId)).where(eq(schema.deal.slug, slug)).get())

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = load((await params).slug)
  // Personal links carry a token, so this page never passes its address to other sites.
  return { title: found ? `${serviceName(found.shop.service, found.shop.customService)} on ${found.label}` : 'Not found', referrer: 'no-referrer', robots: { index: false } }
}

const CLOSED = {
  draft: 'This block is not open yet.',
  confirmed: 'This block is confirmed and closed to new homes.',
  completed: 'This work is done.',
  not_filled: 'Not enough homes joined, so this block did not go ahead. No payment was taken.',
  cancelled: 'The business cancelled this block. No payment was taken.',
} as const

const streets = new Intl.ListFormat('en-US', { type: 'conjunction' })

export default async function PublicDealPage({ params, searchParams }: Props) {
  const found = load((await params).slug)
  if (!found) notFound()
  const { deal, shop } = found
  const { h = null, j = null, c = null, via, left } = await searchParams
  const homeownerId = readLinkToken(env.authSecret, deal.id, h)
  const flyer = flyerFor(db, deal.id, c)
  const joins = activeJoins(db, deal.id)
  const mine = joinByLink(db, env.authSecret, deal.id, { h, j })
  const mustConfirm = mine?.wantsUpdates && !!mine.homeownerId && db.select({ stopped: schema.homeowner.emailsStopped }).from(schema.homeowner).where(eq(schema.homeowner.id, mine.homeownerId)).get()?.stopped
  const hasCustomer = joins.some((join) => join.channel === 'customer')
  const prices = pricesFor(db, deal.id)
  const { nowCents, joinCents, rows } = describeOffer({ prices, homes: joins.length, peakHomes: deal.peakHomes, isIn: mine !== undefined })
  const spots = Math.max(0, deal.maxHomes - joins.length)
  const cutoff = deal.cutoffAt.toLocaleString('en-US', { timeZone: TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric' })

  // A block can cover several neighborhoods, so name the one this visitor came from.
  const areas = areasOf(db, deal)
  const homeAreaId = homeownerId ? db.select({ id: schema.homeowner.areaId }).from(schema.homeowner).where(eq(schema.homeowner.id, homeownerId)).get()?.id : undefined
  const label = (areas.find((a) => a.id === (flyer?.areaId ?? homeAreaId)) ?? areas[0])?.label ?? found.label

  const isOpen = deal.state === 'open' && deal.cutoffAt > new Date()
  const wentAhead = deal.state === 'confirmed' || deal.state === 'completed'
  const canJoin = isOpen && !mine && spots > 0

  return (
    <>
      <SiteHeader tagline />
      <main id="main" className="mx-auto max-w-3xl px-5 pb-12 sm:px-8">
        <h1 className="mt-4 text-2xl sm:text-3xl">{serviceName(shop.service, shop.customService)} on {label}</h1>
        <p className="mt-3 text-lg">{shop.name}, <strong>{showDate(deal.serviceDate)}</strong>, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}.</p>
        {isOpen && hasCustomer && <p className="mt-1">The crew is already booked at 1 home nearby that day.</p>}
        {areas.length > 1 && <p className="mt-1 text-slate">This block covers {areas.length} neighborhoods, around {streets.format(areas.map((a) => a.label.split(',')[0]!))}.</p>}

        {!isOpen && <div className="mt-6"><Notice><strong>{deal.state === 'open' ? 'Joining has closed for this block.' : CLOSED[deal.state]}</strong>{mine && wentAhead && ' Your home is on it.'}</Notice></div>}
        {isOpen && mine && (
          <div className="mt-6">
            <Notice>
              <ShowTop />
              <h2 className="text-xl">You are on this block</h2>
              <p className="mt-1">Your price is <strong>{money(nowCents)} or less</strong>. It can still drop as neighbors join, and it never goes up.</p>
              <p className="mt-1">{mustConfirm ? 'This email address stopped our emails before. To hear about this booking, open the confirmation link sent to that inbox.' : mine.wantsUpdates ? 'We will email you about this booking.' : 'You did not ask for booking emails, so save this page to check back.'}</p>
            </Notice>
          </div>
        )}
        {isOpen && !mine && left && <div className="mt-6"><Notice><ShowTop /><strong>You left the block.</strong> Nothing is owed.{spots > 0 && ` You can join again until ${cutoff}.`}</Notice></div>}
        {isOpen && !mine && spots === 0 && <div className="mt-6"><Notice><strong>This block is full.</strong> No spots are left.</Notice></div>}

        {canJoin && (
          <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3">
            <div><dt>{joins.length ? 'Price now' : 'Price for the first home'}</dt><dd className="font-sign text-3xl leading-none font-black tabular-nums">{money(nowCents)}</dd></div>
            {joins.length > 0 && <div className="border-l-2 border-curb pl-10"><dt>If you join</dt><dd className="font-sign text-3xl leading-none font-black tabular-nums text-sign">{money(joinCents)}</dd></div>}
          </dl>
        )}

        {(deal.state === 'open' || wentAhead) && (
          <>
            <div className="mt-6"><StreetStrip prices={prices} homesJoined={joins.length} peakHomes={deal.peakHomes} /></div>
            <p className="mt-5 text-lg">
              <strong>{joins.length ? `${plural(joins.length, 'home')} booked` : 'No homes booked yet'}{isOpen && spots > 0 && `, ${plural(spots, 'spot')} left`}.</strong>{' '}
              {isOpen ? 'Everyone on the block pays the same price.' : `Each home pays ${money(nowCents)}.`}
            </p>
          </>
        )}
        {isOpen && (
          <>
            {deal.peakHomes > joins.length && <p className="mt-1">A home left, but the price stays where it was.</p>}
            <p className="mt-1">{joins.length < deal.minHomes ? minimumWords(deal.minHomes, hasCustomer) : 'Enough homes are booked for the crew to come.'} {canJoin && `Join by ${cutoff}.`}</p>
          </>
        )}

        {canJoin && (
          <section className="mt-8 border-t-2 border-asphalt pt-6">
            <h2 className="mb-4 text-xl">Join the block</h2>
            <JoinForm slug={deal.slug} via={homeownerId ? (via === 'link' ? 'link' : 'email') : flyer ? 'flyer' : 'link'} token={homeownerId ? h : null} code={flyer ? c : null} isKnown={homeownerId !== null}
              joinPriceCents={joinCents} shop={shop.name} cutoff={cutoff} updatesText={UPDATES_CONSENT.text} alertsText={ALERT_CONSENT.text} exampleAddress={env.publicDemo ? `9001 ${label.split(',')[0]}` : undefined} />
          </section>
        )}
        {isOpen && <div className="mt-8"><PriceList rows={rows} /></div>}
        {isOpen && mine && (
          <section className="mt-8">
            {spots > 0 && (
              <>
                <h2 className="text-xl">Tell a neighbor</h2>
                <p className="mt-1">Send them this link. The address of the page you are on is only for you.</p>
                <p className="mt-1 font-semibold break-all text-sign select-all">{dealUrl(site, deal)}</p>
              </>
            )}
            <p className="mt-6">You pay {shop.name} directly, after the work is done.</p>
            <details className="mt-1">
              <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-sign underline underline-offset-4">Leave this block</summary>
              <form action={leaveAction} className="border-l-4 border-curb pl-4">
                <input type="hidden" name="slug" value={deal.slug} />
                <input type="hidden" name="via" value={via ?? ''} />
                <input type="hidden" name="h" value={h ?? ''} />
                <input type="hidden" name="j" value={j ?? ''} />
                <p className="mb-3 max-w-[60ch]">You can leave until {cutoff}. Your spot opens up for a neighbor, and the price does not go up for anyone else.</p>
                <Button type="submit">Yes, leave this block</Button>
              </form>
            </details>
          </section>
        )}
      </main>
    </>
  )
}
