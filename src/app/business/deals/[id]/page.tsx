import { and, count, eq, inArray } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BlockNav } from '@/components/block-nav'
import { Button } from '@/components/button'
import { DealStateLabel } from '@/components/deal-state'
import { plural } from '@/components/format'
import { StreetStrip } from '@/components/street-strip'
import { showDate, showTime } from '@/domain/dates'
import { hideSmall, reachText } from '@/domain/reach'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { site } from '@/server/runtime'
import { activeJoins, alertsFor, areasOf, dealUrl, membersOf, pricesFor } from '@/server/services/deals'
import { advanceAction, remindAction, simulateAction } from '../../actions'
import { BlockMap, CopyLink, KeepFresh } from './live'

export const metadata: Metadata = { title: 'Block' }

const CAME_FROM = {
  email: 'Email alert',
  flyer: 'Flyer',
  link: 'Shared link',
  customer: 'Booked outside BlockSave',
} as const

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const shop = await requireBusiness()
  const deal = db
    .select()
    .from(schema.deal)
    .where(and(eq(schema.deal.id, (await params).id), eq(schema.deal.businessId, shop.id)))
    .get()
  if (!deal) notFound()
  const areas = areasOf(db, deal)
  const place = areas[0]!
  const joins = activeJoins(db, deal.id)
  const customer = joins.find((j) => j.channel === 'customer')
  const joined = membersOf(joins).length
  // Counted for each neighborhood, because a total could reveal a small one.
  const { homeownerIds, isMoreComing } = alertsFor(db, deal.id)
  const alerts = db
    .select({ areaId: schema.homeowner.areaId, n: count() })
    .from(schema.homeowner)
    .where(inArray(schema.homeowner.id, homeownerIds))
    .groupBy(schema.homeowner.areaId)
    .all()
  const reach = reachText(
    areas.map((a) => ({ label: a.label, people: hideSmall(alerts.find((x) => x.areaId === a.id)?.n ?? 0) })),
  )
  const url = dealUrl(site, deal)

  return (
    <div className="py-6">
      {deal.state === 'open' && <KeepFresh />}
      <BlockNav dealId={deal.id} current="" />
      <DealStateLabel state={deal.state} />
      <h1 className="mt-2 text-2xl sm:text-3xl">{place.label}</h1>
      <p className="mt-2 text-slate">
        {showDate(deal.serviceDate)}, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}.{' '}
        {reach ?? 'Nobody'} alerted{isMoreComing ? ' so far' : ''}.
      </p>
      {deal.state === 'open' && isMoreComing && (
        <p className="mt-1 text-slate">
          People who usually respond, and new sign-ups, heard first. The rest hear a day later if there are
          spots left.
        </p>
      )}
      {areas.length > 1 && (
        <p className="mt-1 text-slate">
          Also offered in{' '}
          {areas
            .slice(1)
            .map((a) => a.label)
            .join('; ')}
          .
        </p>
      )}
      <div className="mt-8">
        <StreetStrip prices={pricesFor(db, deal.id)} homesJoined={joins.length} peakHomes={deal.peakHomes} />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.5fr_1fr]">
        <section className="min-w-0">
          <h2 className="text-xl">Homes on this block</h2>
          {customer && joined > 0 && (
            <p className="mt-1 text-slate">
              Your customer, plus {plural(joined, 'neighbor')} who joined. They all pay the same price.
            </p>
          )}
          <ul className="mt-3 flex flex-col border-t-2 border-asphalt">
            {joined === 0 && (
              <li className={`py-4 ${customer ? 'order-last' : ''}`}>
                {deal.state === 'open'
                  ? 'Nobody has joined yet. You will see each address here when they do.'
                  : 'Nobody joined.'}
              </li>
            )}
            {joins.map((j, i) => (
              <li
                key={j.id}
                className="grid grid-cols-[2.25rem_1fr] gap-x-2 border-b border-curb py-3 sm:grid-cols-[2.25rem_1fr_auto]"
              >
                <span className="font-sign text-xl leading-tight font-black tabular-nums text-sign">
                  {i + 1}
                </span>
                <span>
                  <strong>{j.name}</strong>
                  <br />
                  {j.address}
                </span>
                <span className="text-slate max-sm:col-start-2">{CAME_FROM[j.channel]}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="min-w-0 space-y-6">
          <BlockMap
            label="Map of homes on this block"
            className="h-80"
            areas={areas.map((a, i) => ({
              id: a.id,
              label: a.label,
              center: { lat: a.lat, lon: a.lon },
              boundary: a.boundary,
              shade: i === 0 ? 2 : 1,
            }))}
            pins={joins.map((j, i) => ({
              id: j.id,
              lat: j.lat,
              lon: j.lon,
              text: String(i + 1),
              label: j.address,
            }))}
          />
          <div>
            <h2 className="text-xl">Share it</h2>
            <p className="mt-2 wrap-anywhere">
              <Link href={url} className="text-sign underline">
                {url}
              </Link>
            </p>
            {deal.state === 'open' && (
              <div className="mt-3">
                <CopyLink url={url} />
              </div>
            )}
            {deal.state === 'open' && customer && (
              <p className="mt-3">
                Send it to {customer.name} to pass on. When a neighbor joins, {customer.name} pays less too.
              </p>
            )}
            <ul className="mt-3 text-slate">
              {areas.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4">
                  <Link
                    href={`/business/deals/${deal.id}/flyer${a.id === deal.areaId ? '' : `?area=${a.id}`}`}
                    className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
                  >
                    Flyer for {a.label.split(',')[0]}
                  </Link>
                  <span>
                    Its link:{' '}
                    <Link
                      prefetch={false}
                      href={`${site.appUrl}/f/${a.code}`}
                      className="text-sign underline"
                    >
                      /f/{a.code}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {deal.isSimulated && deal.state === 'open' && (
            <form className="border-t-2 border-curb pt-5">
              <input type="hidden" name="dealId" value={deal.id} />
              <h2 className="text-xl">Demo controls</h2>
              <p className="mt-1 mb-4 text-slate">Stand in for real neighbors and real waiting.</p>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" formAction={simulateAction}>
                  Simulate neighbors
                </Button>
                <Button type="submit" formAction={remindAction}>
                  Send reminders now
                </Button>
                <Button type="submit" formAction={advanceAction}>
                  Advance to cutoff
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  )
}
