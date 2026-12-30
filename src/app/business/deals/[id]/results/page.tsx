import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { BlockNav } from '@/components/block-nav'
import { DealStateLabel } from '@/components/deal-state'
import { money, plural } from '@/components/format'
import { showDate } from '@/domain/dates'
import type { BlockFigures } from '@/domain/results'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { routing } from '@/server/runtime'
import { pricesFor } from '@/server/services/deals'
import { getInsights } from '@/server/services/insights'
import { blockResults, lessonFor, ownedDeal } from '@/server/services/results'
import { showMinutes } from '@/server/services/route-plan'

export const metadata: Metadata = { title: 'Results' }

const CAME_FROM = {
  email: 'Email alert',
  flyer: 'Flyer',
  link: 'Shared link',
  customer: 'Booked outside BlockSave',
} as const

function Row({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-b border-curb py-4">
      <dt>
        <span className="font-semibold">{label}</span>
        {note && <span className="block text-slate">{note}</span>}
      </dt>
      <dd className="font-sign text-2xl font-extrabold tabular-nums">{children}</dd>
    </div>
  )
}

function Figures({
  figures: f,
  isFinal,
  joined,
}: {
  figures: BlockFigures
  isFinal: boolean
  joined: number
}) {
  const off = f.soloPriceCents - f.priceCents
  return (
    <dl className="mt-3 border-t-2 border-asphalt">
      <Row
        label={isFinal ? 'Homes served' : 'Homes to serve'}
        note={isFinal && f.homes < joined ? `${joined} had joined` : undefined}
      >
        {f.homes}
      </Row>
      <Row label="Revenue" note={`${plural(f.homes, 'home')} at ${money(f.priceCents)}`}>
        {money(f.revenueCents)}
      </Row>
      <Row
        label="Total discount"
        note={
          off > 0
            ? `${money(off)} off for each home, from ${money(f.soloPriceCents)}, the price for one home when this block opened`
            : 'Every home paid the price for one home'
        }
      >
        {money(f.discountCents)}
      </Row>
      <Row label="Crew time saved" note="Estimate, compared with a separate trip to each home">
        {showMinutes(f.savedMinutes)}
      </Row>
    </dl>
  )
}

export default async function ResultsPage({ params }: { params: Promise<{ id: string }> }) {
  const shop = await requireBusiness()
  const deal = ownedDeal(db, shop.id, (await params).id)
  if (!deal) notFound()
  const place = db.select().from(schema.area).where(eq(schema.area.id, deal.areaId)).get()!
  const { isFinal, homesJoined, figures, channels } = blockResults(db, deal)
  const isEnded = deal.state === 'not_filled' || deal.state === 'cancelled'
  const isOver = isFinal || isEnded
  const rank = isOver
    ? (await getInsights(db, routing, shop)).areas.find((a) => a.areaId === deal.areaId)?.rank
    : undefined
  const best = pricesFor(db, deal.id).at(-1)!

  return (
    <div className="py-6">
      <BlockNav dealId={deal.id} current="/results" />
      <DealStateLabel state={deal.state} />
      <h1 className="mt-2 text-2xl sm:text-3xl">{place.label}</h1>
      <p className="mt-2 text-slate">
        {showDate(deal.serviceDate)}.{deal.isSimulated && ' Simulated block.'}
      </p>

      <div className="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-[1.5fr_1fr]">
        <section>
          <h2 className="text-xl">
            {isFinal ? 'What this block brought in' : isEnded ? 'What happened' : 'Expected results'}
          </h2>
          {deal.state === 'not_filled' && (
            <p className="mt-3 max-w-[60ch] border-t-2 border-asphalt py-4 text-lg">
              This block did not fill. It needed {plural(deal.minHomes, 'home')} and {homesJoined} joined, so
              no work was booked and there is no revenue to show. The lowest price on offer was{' '}
              {money(best.priceCents)} at {plural(best.homes, 'home')}.
            </p>
          )}
          {deal.state === 'cancelled' && (
            <p className="mt-3 border-t-2 border-asphalt py-4 text-lg">
              This block was cancelled, so there are no results.
            </p>
          )}
          {!isOver && (
            <p className="mt-2 max-w-[60ch] text-slate">
              {deal.state === 'confirmed'
                ? `If every home that joined is served. Real figures replace these when you mark homes served.`
                : homesJoined < deal.minHomes
                  ? `If this block reaches its minimum of ${plural(deal.minHomes, 'home')}. It has ${homesJoined} so far.`
                  : `If the ${plural(homesJoined, 'home')} joined so far are served. More homes would change these figures.`}
            </p>
          )}
          {!isEnded && <Figures figures={figures} isFinal={isFinal} joined={homesJoined} />}
        </section>
        <section>
          <h2 className="text-xl">Where {isFinal ? 'served' : 'joined'} homes came from</h2>
          <dl className="mt-3 border-t-2 border-asphalt">
            {channels.map((c) => (
              <div key={c.channel} className="flex justify-between border-b border-curb py-3">
                <dt>{CAME_FROM[c.channel]}</dt>
                <dd className="font-bold tabular-nums">{plural(c.homes, 'home')}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3">
            <Link
              href="/business/channels"
              className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
            >
              Compare email and flyers
            </Link>
          </p>
        </section>
      </div>

      {isOver && (
        <section className="mt-10 border-t-2 border-asphalt pt-5">
          <h2 className="text-xl">What this block taught us</h2>
          <p className="mt-2 max-w-[65ch] text-lg">
            {lessonFor(db, deal)}
            {rank && ` This neighborhood is number ${rank} on your list now.`}
          </p>
          <p className="mt-2">
            <Link
              href="/business"
              className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
            >
              See where to work next
            </Link>
          </p>
        </section>
      )}
    </div>
  )
}
