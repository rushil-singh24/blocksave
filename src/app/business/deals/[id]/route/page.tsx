import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { BlockNav } from '@/components/block-nav'
import { DealStateLabel } from '@/components/deal-state'
import { plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { localDate, showDate, showTime } from '@/domain/dates'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { activeJoins, type Deal } from '@/server/services/deals'
import { canCompleteNow, ownedDeal } from '@/server/services/results'
import { planBlock, showMinutes, type RoutePlan } from '@/server/services/route-plan'
import { BlockMap } from '../live'
import { PrintButton, ServedForm } from './controls'

export const metadata: Metadata = { title: 'Route' }

function whyNoRoute(deal: Deal, joined: number): string {
  if (deal.state === 'open')
    return `The route will be ready once this block is confirmed. Joining closes ${showDate(localDate(deal.cutoffAt))}. It has ${plural(joined, 'home')} so far and needs at least ${deal.minHomes}.`
  if (deal.state === 'not_filled')
    return `There is no route, because this block did not fill. It needed ${plural(deal.minHomes, 'home')} and ${joined} joined.`
  if (deal.state === 'cancelled') return 'There is no route, because this block was cancelled.'
  return 'There are no homes to visit on this block.'
}

function Stops({ plan, canTick, isDone }: { plan: RoutePlan; canTick: boolean; isDone: boolean }) {
  return (
    <>
      <p className="border-t-2 border-asphalt py-3 print:py-2">
        Leave your shop by <strong className="tabular-nums">{plan.leaveShop}</strong>
      </p>
      <ol>
        {plan.stops.map((s, i) => (
          <li
            key={s.id}
            className="grid break-inside-avoid grid-cols-[2.5rem_minmax(0,1fr)_auto] print:border-t print:border-control"
          >
            {/* The road runs down the sheet and each stop is a house number on it. */}
            <div className="relative flex justify-center pt-4 print:justify-start print:pt-1">
              <span className="absolute inset-y-0 w-4 bg-asphalt print:hidden" />
              <span className="absolute inset-y-0 w-0.5 bg-[repeating-linear-gradient(var(--color-paper)_0_12px,transparent_12px_24px)] print:hidden" />
              <span className="relative grid size-10 place-items-center print:size-8 print:text-lg rounded-control border-2 border-paper bg-sign pt-0.5 font-sign text-xl leading-none font-black tabular-nums text-paper print:border-asphalt print:bg-paper print:text-asphalt">
                {i + 1}
              </span>
            </div>
            <div
              className={`py-4 pl-4 print:grid print:grid-cols-[6.5rem_1fr] print:border-0 print:py-1 ${i > 0 ? 'border-t border-curb' : ''}`}
            >
              <p className="font-sign text-xl leading-tight font-extrabold whitespace-nowrap tabular-nums">
                <span className="sr-only">Arrive about </span>
                {s.arrives}
              </p>
              <p className="mt-1 print:mt-0 print:leading-tight">
                <strong>{s.name}</strong>
                <br />
                {s.address}
              </p>
              <a
                href={s.directionsUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`Directions to stop ${i + 1}, ${s.address}`}
                className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4 print:hidden"
              >
                Directions
              </a>
            </div>
            <div className={`py-4 pl-4 print:border-0 print:py-1 ${i > 0 ? 'border-t border-curb' : ''}`}>
              {canTick && (
                <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold print:hidden">
                  <input type="checkbox" name="joinId" value={s.id} className="size-6 accent-sign" />
                  Served<span className="sr-only"> {s.name}</span>
                </label>
              )}
              {isDone && (
                <p className={`font-semibold ${s.servedAt ? 'text-sign' : 'text-slate'}`}>
                  {s.servedAt ? 'Served' : 'Not served'}
                </p>
              )}
              {!isDone && (
                <span className="hidden items-center gap-2 print:flex">
                  <span className="size-7 border-2 border-asphalt" />
                  Done
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="border-y border-curb py-3 print:border-control print:py-2">
        Last job ends about <strong className="tabular-nums">{plan.lastJobEnds}</strong>. Back at your shop
        about <strong className="tabular-nums">{plan.backAtShop}</strong>.
      </p>
    </>
  )
}

export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  const shop = await requireBusiness()
  const deal = ownedDeal(db, shop.id, (await params).id)
  if (!deal) notFound()
  const place = db.select().from(schema.area).where(eq(schema.area.id, deal.areaId)).get()!
  const joins = activeJoins(db, deal.id)
  const isDone = deal.state === 'completed'
  const plan = deal.state === 'confirmed' || isDone ? planBlock(shop, deal, joins) : null
  const canTick = canCompleteNow(deal)
  const stops = plan && <Stops plan={plan} canTick={canTick} isDone={isDone} />

  return (
    <div className="py-6 print:py-0">
      {/* Space for the on-screen footer would push a full day onto a second page. */}
      <style>{'@page { margin: 12mm } @media print { body, main { padding-bottom: 0 } }'}</style>
      <BlockNav dealId={deal.id} current="/route" />
      <div className="print:hidden">
        <DealStateLabel state={deal.state} />
      </div>
      <p className="hidden font-semibold print:block">{shop.name}: job sheet</p>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="mt-2 text-2xl sm:text-3xl print:mt-1 print:text-2xl">{place.label}</h1>
          <p className="mt-2 text-slate">
            {showDate(deal.serviceDate)}, arrive between {showTime(deal.windowStart)} and{' '}
            {showTime(deal.windowEnd)}.{deal.isSimulated && ' Simulated block.'}
          </p>
        </div>
        {plan && <PrintButton />}
      </div>

      {!plan ? (
        <p className="mt-8 max-w-[60ch] border-t-2 border-asphalt py-6 text-lg">
          {whyNoRoute(deal, joins.length)}
        </p>
      ) : (
        <>
          {plan.runsLate && !isDone && (
            <div className="mt-6 print:mt-3">
              <Notice tone="error">
                <strong>This day runs long.</strong> The last job should end about {plan.lastJobEnds}, after
                your arrival window closes at {showTime(deal.windowEnd)}.
              </Notice>
            </div>
          )}
          <div className="mt-8 grid gap-x-12 gap-y-10 lg:grid-cols-[1.4fr_1fr] print:mt-4 print:block print:space-y-3">
            <section>
              <h2 className="mb-3 text-xl print:hidden">{plural(plan.stops.length, 'stop')}, in order</h2>
              {canTick ? (
                <ServedForm
                  dealId={deal.id}
                  note={`Tick the homes you finished. This closes the block and cannot be undone.${deal.isSimulated ? ' It is a simulated block, so you can finish it before the work day.' : ''}`}
                >
                  {stops}
                </ServedForm>
              ) : (
                stops
              )}
              {!canTick && !isDone && (
                <p className="mt-6 text-slate print:hidden">
                  You can mark homes served from {showDate(deal.serviceDate)}.
                </p>
              )}
            </section>
            <section className="space-y-6 print:space-y-2">
              <div className="print:hidden">
                <BlockMap
                  label={`Map of the stops in ${place.label}, numbered in order`}
                  className="h-80 lg:h-[26rem]"
                  areas={[
                    { id: place.id, label: place.label, center: place, boundary: place.boundary, shade: 1 },
                  ]}
                  pins={plan.stops.map((s, i) => ({
                    id: s.id,
                    lat: s.lat,
                    lon: s.lon,
                    text: String(i + 1),
                    label: s.address,
                  }))}
                  path={plan.stops.map(({ lat, lon }) => ({ lat, lon }))}
                />
                <p className="mt-2 text-sm text-slate">
                  The dashed line shows the order of stops, not the roads to take.
                </p>
              </div>
              <dl className="border-t-2 border-asphalt print:flex print:justify-between print:border-0">
                {[
                  ['Driving and parking', showMinutes(plan.driveMinutes)],
                  [`Work, ${shop.minutesPerJob} min per home`, showMinutes(plan.jobMinutes)],
                  ['Whole day', showMinutes(plan.driveMinutes + plan.jobMinutes)],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex justify-between gap-4 border-b border-curb py-3 print:border-0 print:py-0"
                  >
                    <dt>{label}</dt>
                    <dd className="font-bold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm text-slate">
                All times are estimates from straight-line distance and your usual time per home. They do not
                include traffic or breaks.
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
