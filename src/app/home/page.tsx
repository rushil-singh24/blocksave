import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Button, buttonClass } from '@/components/button'
import { DealStateLabel } from '@/components/deal-state'
import { money, plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { PricePlate } from '@/components/price-plate'
import { TIME_ZONE } from '@/domain/config'
import { showDate, showTime } from '@/domain/dates'
import { serviceName } from '@/domain/services'
import { requireHomeowner } from '@/server/auth'
import { db, schema } from '@/server/db'
import { site } from '@/server/runtime'
import { dealUrl, type Deal } from '@/server/services/deals'
import { alertStatus, blocksFor, servicesFor } from '@/server/services/homeowners'
import { leaveAction } from './actions'
import { AlertStatusText } from './alert-status'

export const metadata: Metadata = { title: 'Your street' }

const link = 'font-semibold text-sign underline underline-offset-4'

const OUTCOME: Partial<Record<Deal['state'], string>> = {
  not_filled: 'Not enough homes joined, so this block did not go ahead. No payment was taken.',
  cancelled: 'The business cancelled this block. No payment was taken.',
}

export default async function HomeownerPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>
}) {
  const person = await requireHomeowner()
  const { label } = db
    .select({ label: schema.area.label })
    .from(schema.area)
    .where(eq(schema.area.id, person.areaId))
    .get()!
  const { nearby, joined } = blocksFor(db, person)
  const wanted = servicesFor(db, person.id).map((s) => serviceName(s).toLowerCase())
  const cutoff = (d: Deal) =>
    d.cutoffAt.toLocaleString('en-US', {
      timeZone: TIME_ZONE,
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
    })

  return (
    <>
      {(await searchParams).welcome && (
        <div className="pt-4">
          <Notice>
            <strong>You are signed up.</strong> <AlertStatusText person={person} />
          </Notice>
        </div>
      )}
      <h1 className="pt-6 text-2xl sm:text-3xl">{label}</h1>
      <p className="mt-2 text-slate">
        {person.name}, {person.address}
      </p>

      <section className="mt-8">
        <h2 className="border-b-2 border-asphalt pb-2 text-xl">Open near you</h2>
        {nearby.length === 0 ? (
          <div className="border-b border-curb py-6">
            <p className="max-w-[60ch]">
              No crew has {joined.some((j) => j.deal.state === 'open') ? 'another' : 'a'} block open here
              right now for{' '}
              {new Intl.ListFormat('en-US', { type: 'disjunction' }).format(wanted) ||
                'the services you want'}
              .
            </p>
            <p className="mt-1 max-w-[60ch] text-slate">
              {alertStatus(person) === 'on'
                ? 'When one opens, we will email you and it will show up here.'
                : 'When one opens, it will show up here.'}{' '}
              <Link href="/home/preferences" className={link}>
                Change your services
              </Link>
            </p>
          </div>
        ) : (
          <ul>
            {nearby.map(
              ({ deal, shop, service, customService, homes, spots, priceCents, joinPriceCents }) => (
                <li
                  key={deal.id}
                  className="grid gap-x-8 gap-y-4 border-b border-curb py-6 sm:grid-cols-[1fr_auto] sm:items-center"
                >
                  <div>
                    <h3 className="text-lg">
                      {serviceName(service, customService)} with {shop}
                    </h3>
                    <p>
                      {showDate(deal.serviceDate)}, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}
                    </p>
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <PricePlate cents={priceCents} />{' '}
                      <span>
                        {joinPriceCents < priceCents
                          ? `now, or ${money(joinPriceCents)} once you join`
                          : 'now, and it can only go down'}
                      </span>
                    </p>
                    <p className="mt-3 text-slate">
                      {homes ? `${plural(homes, 'home')} booked` : 'No homes booked yet'},{' '}
                      {spots ? `${plural(spots, 'spot')} left` : 'no spots left'}. Join by {cutoff(deal)}.
                    </p>
                  </div>
                  <a href={dealUrl(site, deal, person.id, 'link')} className={buttonClass()}>
                    {spots ? 'See this block' : 'See this full block'}
                  </a>
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="border-b-2 border-asphalt pb-2 text-xl">Blocks you joined</h2>
        <ul>
          {joined.length === 0 && (
            <li className="border-b border-curb py-6">
              None yet. When you join a block, its date and price stay here.
            </li>
          )}
          {joined.map(
            ({ joinId, deal, shop, service, customService, label: place, homes, priceCents, canLeave }) => (
              <li key={joinId} className="border-b border-curb py-6">
                <div className="grid gap-x-8 gap-y-2 sm:grid-cols-[1fr_auto]">
                  <div>
                    <h3 className="text-lg">
                      <a
                        href={dealUrl(site, deal, person.id, 'link')}
                        className="text-sign underline-offset-4 hover:underline"
                      >
                        {serviceName(service, customService)} with {shop}
                      </a>
                    </h3>
                    <p>
                      {showDate(deal.serviceDate)}, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}
                    </p>
                    <p className="text-slate">
                      {OUTCOME[deal.state] ?? (
                        <>
                          {plural(homes, 'home')} booked around {place}. Your price is{' '}
                          <strong className="text-asphalt">{money(priceCents)}</strong>
                          {deal.state === 'open' ? ' or less.' : '.'}
                        </>
                      )}
                    </p>
                  </div>
                  <p>
                    <DealStateLabel state={deal.state} />
                  </p>
                </div>
                {canLeave && (
                  <details className="mt-2">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-sign underline underline-offset-4">
                      Leave this block
                    </summary>
                    <form action={leaveAction} className="border-l-4 border-curb pl-4">
                      <input type="hidden" name="joinId" value={joinId} />
                      <p className="mb-3 max-w-[60ch]">
                        Your spot opens up for a neighbor. The price does not go up for anyone else. You can
                        join again until {cutoff(deal)}, if there is still a spot.
                      </p>
                      <Button type="submit">Yes, leave this block</Button>
                    </form>
                  </details>
                )}
              </li>
            ),
          )}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="border-b-2 border-asphalt pb-2 text-xl">Email alerts</h2>
        <p className="mt-4 max-w-[60ch]">
          <AlertStatusText person={person} />
        </p>
        <p className="mt-1">
          <Link href="/home/preferences" className={`inline-flex min-h-11 items-center ${link}`}>
            {person.alertsOn ? 'Change, pause or stop alerts' : 'Turn alerts on'}
          </Link>
        </p>
      </section>
    </>
  )
}
