import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { money, plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { SiteHeader } from '@/components/site-header'
import { StreetStrip } from '@/components/street-strip'
import { TIME_ZONE } from '@/domain/config'
import { showDate, showTime } from '@/domain/dates'
import { serviceName } from '@/domain/services'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { activeJoins, currentPrice, pricesFor } from '@/server/services/deals'
import { ALERT_CONSENT, UPDATES_CONSENT } from '@/server/services/joins'
import { readLinkToken } from '@/server/services/links'
import { flyerFor } from '@/server/services/visits'
import { JoinForm } from './join-form'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ h?: string; c?: string; via?: string }>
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
  not_filled: 'Not enough homes joined, so this day is off. Nobody was charged.',
  cancelled: 'The business cancelled this day. Nobody was charged.',
} as const

export default async function PublicDealPage({ params, searchParams }: Props) {
  const found = load((await params).slug)
  if (!found) notFound()
  const { deal, shop, label } = found
  const { h = null, c = null, via } = await searchParams
  const homeownerId = readLinkToken(env.authSecret, deal.id, h)
  const flyer = flyerFor(db, deal.id, c)
  const joins = activeJoins(db, deal.id)
  const prices = pricesFor(db, deal.id)
  const now = currentPrice(prices, deal.peakHomes)
  const next = prices.find((p) => p.homes > deal.peakHomes && p.priceCents < now)
  const spots = deal.maxHomes - joins.length
  const joined = homeownerId !== null && joins.some((j) => j.homeownerId === homeownerId)
  const cutoff = deal.cutoffAt.toLocaleString('en-US', { timeZone: TIME_ZONE, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric' })

  return (
    <>
      <SiteHeader tagline />
      <main className="mx-auto max-w-3xl px-5 pb-12 sm:px-8">
        <h1 className="mt-4 text-2xl sm:text-3xl">{serviceName(shop.service, shop.customService)} on {label}</h1>
        <p className="mt-3 text-lg">{shop.name} will be on your street on <strong>{showDate(deal.serviceDate)}</strong>, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}.</p>

        <div className="mt-8"><StreetStrip prices={prices} homesJoined={joins.length} peakHomes={deal.peakHomes} /></div>
        <p className="mt-6 text-lg">
          <strong>{plural(joins.length, 'home')} joined.</strong>{' '}
          {deal.state === 'open' && (next ? `${plural(next.homes - joins.length, 'more home')} and everyone pays ${money(next.priceCents)}.` : 'This is the lowest price.')}
        </p>
        {deal.state === 'open' && <p className="mt-1 text-slate">Join by {cutoff}. {joins.length < deal.minHomes ? `The crew comes if at least ${deal.minHomes} homes join.` : 'Enough homes have joined for the crew to come.'}</p>}

        <div className="mt-8 border-t-2 border-asphalt pt-6">
          {deal.state !== 'open' ? <Notice>{CLOSED[deal.state]}</Notice>
            : joined ? <Notice><strong>You are on this block.</strong> Share this page with a neighbor to bring the price down for everyone.</Notice>
            : spots <= 0 ? <Notice>This block is full.</Notice>
            : <JoinForm slug={deal.slug} via={homeownerId ? (via === 'link' ? 'link' : 'email') : flyer ? 'flyer' : 'link'} token={homeownerId ? h : null} code={flyer ? c : null} isKnown={homeownerId !== null}
                joinPriceCents={currentPrice(prices, Math.max(deal.peakHomes, joins.length + 1))} updatesText={UPDATES_CONSENT.text} alertsText={ALERT_CONSENT.text} />}
        </div>
      </main>
    </>
  )
}
