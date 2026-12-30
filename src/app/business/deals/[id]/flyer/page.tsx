import { networkInterfaces } from 'node:os'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BlockNav } from '@/components/block-nav'
import { plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { PAPER, TIME_ZONE } from '@/domain/config'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { site } from '@/server/runtime'
import { activeJoins, dealFacts, pricesFor } from '@/server/services/deals'
import {
  flyerUrl,
  MAX_HANDED_OUT,
  opensOnPhones,
  ownFlyer,
  signedUpIn,
  suggestedFlyers,
} from '@/server/services/flyers'
import { HandedOutForm, PrintButton } from './controls'
import { FlyerSheet } from './sheet'

export const metadata: Metadata = { title: 'Flyer' }

const FORMATS = [
  ['letter', 'Flyer', 'Full page'],
  ['hanger', 'Door hanger', 'Two per page'],
] as const

/** This computer's address on its own network, as APP_URL would need it. */
function networkUrl(): string {
  const url = new URL(site.appUrl)
  const own = Object.values(networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
  url.hostname = own?.address ?? '192.168.1.20'
  return url.origin
}

export default async function FlyerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ format?: string; area?: string }>
}) {
  const shop = await requireBusiness()
  const { area, format: wanted } = await searchParams
  const found = ownFlyer(db, shop.id, (await params).id, area)
  if (!found) notFound()
  const { deal, place, batch, scans, areas } = found
  const format = wanted === 'hanger' ? 'hanger' : 'letter'
  const link = (areaId: string, as: string) =>
    `?${new URLSearchParams({ ...(areaId !== deal.areaId && { area: areaId }), ...(as === 'hanger' && { format: as }) })}`
  const joins = activeJoins(db, deal.id)
  const signedUp = signedUpIn(db, place.id)
  const facts = dealFacts(db, deal)
  const quantity = suggestedFlyers(place.homes)
  const isClosed = deal.state !== 'open'
  const isFull = !isClosed && joins.length >= deal.maxHomes

  return (
    <div className="py-6 print:p-0">
      <BlockNav dealId={deal.id} current="/flyer" />
      <div className="print:hidden">
        <h1 className="text-2xl sm:text-3xl">Flyer for {place.label}</h1>
        <p className="mt-2 max-w-[65ch]">
          Flyers reach homes that are not on BlockSave yet.{' '}
          {signedUp === null ? 'Fewer than 5 people' : plural(signedUp, 'person', 'people')} here get email
          alerts, and there are {place.homes} homes.
        </p>
        {areas.length > 1 && (
          <nav aria-label="Neighborhood for this flyer" className="mt-5">
            <p className="mb-2 font-semibold">
              This block covers {areas.length} neighborhoods. Each has its own flyer and code.
            </p>
            <ul className="flex flex-wrap gap-2">
              {areas.map((a) => (
                <li key={a.id}>
                  <Link
                    href={link(a.id, format)}
                    scroll={false}
                    aria-current={a.id === place.id ? 'true' : undefined}
                    className="inline-flex min-h-11 items-center rounded-control border-2 border-sign bg-paper px-3 font-semibold text-sign hover:bg-fog aria-[current]:bg-sign aria-[current]:text-paper"
                  >
                    {a.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {(isClosed || isFull) && (
          <div className="mt-5">
            <Notice>
              <strong>{isFull ? 'This block is full.' : 'This block can no longer be joined.'}</strong> You
              can still view the flyer, but do not hand out more. Anyone who scans it will see that{' '}
              {isFull ? 'no spots are left' : 'the block is closed'}.
            </Notice>
          </div>
        )}
        {!isClosed && !opensOnPhones(site.appUrl) && (
          <div className="mt-5">
            <Notice>
              <strong>Phones cannot open this QR code yet.</strong> It points to{' '}
              {new URL(site.appUrl).hostname}, which only works on this computer. Before you print:
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>
                  Set this line in <code>.env.local</code>:{' '}
                  <code className="font-semibold break-all">APP_URL={networkUrl()}</code>
                </li>
                {/* The development server refuses other devices, so a phone would load the page but its scan would not count. */}
                <li>
                  Stop BlockSave and start it with <code className="font-semibold">pnpm dev</code>, then open
                  this page again.
                </li>
                <li>Scan with a phone on the same Wi-Fi.</li>
              </ol>
            </Notice>
          </div>
        )}
      </div>

      <div className="mt-6 grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] print:mt-0 print:block">
        <div className="lg:order-2 print:hidden">
          <nav aria-label="Flyer format" className="grid grid-cols-2 border-2 border-sign">
            {FORMATS.map(([value, label, note]) => (
              <Link
                key={value}
                href={link(place.id, value)}
                scroll={false}
                aria-current={value === format ? 'true' : undefined}
                className="min-h-11 bg-paper px-3 py-2 text-sign hover:bg-fog aria-[current]:bg-sign aria-[current]:text-paper"
              >
                <span className="block font-sign text-lg leading-tight font-bold">{label}</span>
                <span className="block text-sm">{note}</span>
              </Link>
            ))}
          </nav>
          <div className="mt-4">
            <PrintButton>{format === 'hanger' ? 'Print door hangers' : 'Print flyer'}</PrintButton>
          </div>
          <p className="mt-2 text-sm text-slate">
            Use US Letter paper at 100% scale. Black and white works too.
            {format === 'hanger' && ' Heavy paper hangs best. Cut along the dashed lines.'}
          </p>

          <section className="mt-8 border-t-2 border-asphalt pt-4">
            <h2 className="text-xl">How many to print</h2>
            <p className="mt-1 font-sign text-3xl font-black tabular-nums">{quantity}</p>
            <p className="mt-1">
              One for every {Math.round(1 / PAPER.flyersPerHome)} of the {place.homes} homes here, rounded up
              to the next {PAPER.step}.
              {format === 'hanger' && ` That is ${plural(Math.ceil(quantity / 2), 'sheet')}.`}
            </p>
          </section>

          <section className="mt-8 border-t-2 border-asphalt pt-4">
            <h2 className="text-xl">What you handed out</h2>
            <dl className="mt-2 mb-4 flex justify-between border-b border-curb pb-2 tabular-nums">
              <dt>Scans so far</dt>
              <dd className="font-semibold">
                {scans}
                {batch.handedOut > 0 && ` from ${plural(batch.handedOut, 'flyer')}`}
              </dd>
            </dl>
            <HandedOutForm
              key={place.id}
              dealId={deal.id}
              areaId={place.id}
              handedOut={batch.handedOut}
              max={MAX_HANDED_OUT}
            />
            <p className="mt-4 text-sm text-slate">
              Scans per flyer help rank this neighborhood in{' '}
              <Link href="/business" className="text-sign underline underline-offset-4">
                where to work next
              </Link>
              .
            </p>
          </section>
        </div>

        <FlyerSheet
          format={format}
          facts={{
            areaLabel: place.label,
            business: facts.business,
            service: facts.service_label.charAt(0).toUpperCase() + facts.service_label.slice(1),
            date: facts.service_date,
            window: facts.arrival_window,
            minHomes: deal.minHomes,
            hasCustomer: joins.some((j) => j.channel === 'customer'),
            prices: pricesFor(db, deal.id),
            url: flyerUrl(site, batch.code),
            joinBy: deal.cutoffAt.toLocaleString('en-US', {
              timeZone: TIME_ZONE,
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              hour: 'numeric',
            }),
          }}
        />
      </div>
    </div>
  )
}
