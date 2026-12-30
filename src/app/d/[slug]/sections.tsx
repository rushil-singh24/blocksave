import type { ReactNode } from 'react'
import { Button } from '@/components/button'
import { money, plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { StreetStrip } from '@/components/street-strip'
import { showDate, showTime } from '@/domain/dates'
import { minimumWords } from '@/domain/offer'
import { leaveAction } from './actions'
import type { Block, LinkQuery } from './load-block'
import { ShowTop } from './show-top'

const CLOSED = {
  open: 'Joining has closed for this block.',
  draft: 'This block is not open yet.',
  confirmed: 'This block is confirmed and closed to new homes.',
  completed: 'This work is done.',
  not_filled: 'Not enough homes joined, so this block did not go ahead. No payment was taken.',
  cancelled: 'The business cancelled this block. No payment was taken.',
} as const

const streetList = new Intl.ListFormat('en-US', { type: 'conjunction' })

export function Heading({
  block: { deal, shop, service, label, streets, isOpen, hasCustomer },
}: {
  block: Block
}) {
  return (
    <>
      <h1 className="mt-4 text-2xl sm:text-3xl">
        {service} on {label}
      </h1>
      <p className="mt-3 text-lg">
        {shop.name}, <strong>{showDate(deal.serviceDate)}</strong>, {showTime(deal.windowStart)} to{' '}
        {showTime(deal.windowEnd)}.
      </p>
      {isOpen && hasCustomer && <p className="mt-1">The crew is already booked at 1 home nearby that day.</p>}
      {streets.length > 1 && (
        <p className="mt-1 text-slate">
          This block covers {streets.length} neighborhoods, around {streetList.format(streets)}.
        </p>
      )}
    </>
  )
}

const Boxed = ({ children }: { children: ReactNode }) => (
  <div className="mt-6">
    <Notice>{children}</Notice>
  </div>
)

/** Where this visitor stands: closed, on the block, just left, or too late for a spot. */
export function Standing({ block }: { block: Block }) {
  const { deal, isOpen, mine, wentAhead, hasLeft, spots, cutoff } = block
  if (!isOpen)
    return (
      <Boxed>
        <strong>{CLOSED[deal.state]}</strong>
        {mine && wentAhead && ' Your home is on it.'}
      </Boxed>
    )
  if (mine) return <OnTheBlock block={block} />
  return (
    <>
      {hasLeft && (
        <Boxed>
          <ShowTop />
          <strong>You left the block.</strong> Nothing is owed.
          {spots > 0 && ` You can join again until ${cutoff}.`}
        </Boxed>
      )}
      {spots === 0 && (
        <Boxed>
          <strong>This block is full.</strong> No spots are left.
        </Boxed>
      )}
    </>
  )
}

function emailWords({ mustConfirm, mine }: Block) {
  if (mustConfirm)
    return 'This email address stopped our emails before. To hear about this booking, open the confirmation link sent to that inbox.'
  return mine?.wantsUpdates
    ? 'We will email you about this booking.'
    : 'You did not ask for booking emails, so save this page to check back.'
}

function OnTheBlock({ block }: { block: Block }) {
  return (
    <Boxed>
      <ShowTop />
      <h2 className="text-xl">You are on this block</h2>
      <p className="mt-1">
        Your price is <strong>{money(block.offer.nowCents)} or less</strong>. It can still drop as neighbors
        join, and it never goes up.
      </p>
      <p className="mt-1">{emailWords(block)}</p>
    </Boxed>
  )
}

export function PriceNow({ block: { homes, offer } }: { block: Block }) {
  return (
    <dl className="mt-6 flex flex-wrap gap-x-10 gap-y-3">
      <div>
        <dt>{homes ? 'Price now' : 'Price for the first home'}</dt>
        <dd className="font-sign text-3xl leading-none font-black tabular-nums">{money(offer.nowCents)}</dd>
      </div>
      {homes > 0 && (
        <div className="border-l-2 border-curb pl-10">
          <dt>If you join</dt>
          <dd className="font-sign text-3xl leading-none font-black tabular-nums text-sign">
            {money(offer.joinCents)}
          </dd>
        </div>
      )}
    </dl>
  )
}

/** The street of homes, and how close the block is to going ahead. */
export function Progress({ block }: { block: Block }) {
  const { deal, prices, homes, spots, isOpen, offer } = block
  return (
    <>
      <div className="mt-6">
        <StreetStrip prices={prices} homesJoined={homes} peakHomes={deal.peakHomes} />
      </div>
      <p className="mt-5 text-lg">
        <strong>
          {homes ? `${plural(homes, 'home')} booked` : 'No homes booked yet'}
          {isOpen && spots > 0 && `, ${plural(spots, 'spot')} left`}.
        </strong>{' '}
        {isOpen ? 'Everyone on the block pays the same price.' : `Each home pays ${money(offer.nowCents)}.`}
      </p>
      {isOpen && <Minimum block={block} />}
    </>
  )
}

function Minimum({ block: { deal, homes, hasCustomer, canJoin, cutoff } }: { block: Block }) {
  return (
    <>
      {deal.peakHomes > homes && <p className="mt-1">A home left, but the price stays where it was.</p>}
      <p className="mt-1">
        {homes < deal.minHomes
          ? minimumWords(deal.minHomes, hasCustomer)
          : 'Enough homes are booked for the crew to come.'}{' '}
        {canJoin && `Join by ${cutoff}.`}
      </p>
    </>
  )
}

/** For someone on the block: a link to pass on, and a way out. */
export function YourBooking({
  block: { deal, shop, spots, cutoff, shareUrl },
  query,
}: {
  block: Block
  query: LinkQuery
}) {
  return (
    <section className="mt-8">
      {spots > 0 && (
        <>
          <h2 className="text-xl">Tell a neighbor</h2>
          <p className="mt-1">Send them this link. The address of the page you are on is only for you.</p>
          <p className="mt-1 font-semibold break-all text-sign select-all">{shareUrl}</p>
        </>
      )}
      <p className="mt-6">You pay {shop.name} directly, after the work is done.</p>
      <details className="mt-1">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-sign underline underline-offset-4">
          Leave this block
        </summary>
        <form action={leaveAction} className="border-l-4 border-curb pl-4">
          <input type="hidden" name="slug" value={deal.slug} />
          <input type="hidden" name="via" value={query.via ?? ''} />
          <input type="hidden" name="h" value={query.h ?? ''} />
          <input type="hidden" name="j" value={query.j ?? ''} />
          <p className="mb-3 max-w-[60ch]">
            You can leave until {cutoff}. Your spot opens up for a neighbor, and the price does not go up for
            anyone else.
          </p>
          <Button type="submit">Yes, leave this block</Button>
        </form>
      </details>
    </section>
  )
}
