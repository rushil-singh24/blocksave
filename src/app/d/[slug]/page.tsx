import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { SiteHeader } from '@/components/site-header'
import { ALERT_CONSENT, UPDATES_CONSENT } from '@/server/services/joins'
import { JoinForm } from './join-form'
import { findBlock, loadBlock, type LinkQuery } from './load-block'
import { PriceList } from './price-list'
import { Heading, PriceNow, Progress, Standing, YourBooking } from './sections'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<LinkQuery>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = findBlock((await params).slug)
  // Personal links carry a token, so this page never passes its address to other sites.
  return {
    title: found ? `${found.service} on ${found.label}` : 'Not found',
    referrer: 'same-origin',
    robots: { index: false },
  }
}

export default async function PublicDealPage({ params, searchParams }: Props) {
  const found = findBlock((await params).slug)
  if (!found) notFound()
  const query = await searchParams
  const block = loadBlock(found, query)
  const { deal, shop, link, offer, cutoff, isOpen, canJoin } = block

  return (
    <>
      <SiteHeader tagline />
      <main id="main" className="mx-auto max-w-3xl px-5 pb-12 sm:px-8">
        <Heading block={block} />
        <Standing block={block} />
        {canJoin && <PriceNow block={block} />}
        {(deal.state === 'open' || block.wentAhead) && <Progress block={block} />}
        {canJoin && (
          <section className="mt-8 border-t-2 border-asphalt pt-6">
            <h2 className="mb-4 text-xl">Join the block</h2>
            <JoinForm
              slug={deal.slug}
              {...link}
              isKnown={link.token !== null}
              joinPriceCents={offer.joinCents}
              shop={shop.name}
              cutoff={cutoff}
              updatesText={UPDATES_CONSENT.text}
              alertsText={ALERT_CONSENT.text}
              exampleAddress={block.exampleAddress}
            />
          </section>
        )}
        {isOpen && (
          <div className="mt-8">
            <PriceList rows={offer.rows} />
          </div>
        )}
        {isOpen && block.mine && <YourBooking block={block} query={query} />}
      </main>
    </>
  )
}
