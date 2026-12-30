import type { Metadata } from 'next'
import Link from 'next/link'
import { Button } from '@/components/button'
import { plural } from '@/components/format'
import { Notice } from '@/components/notice'
import type { Shade } from '@/components/street-map'
import { TIME_ZONE } from '@/domain/config'
import { firstBlockDay, isDay, isMonth, localDate, monthDays, monthOf, showDate } from '@/domain/dates'
import { milesBetween } from '@/domain/geo'
import { rankingSteps, type Action } from '@/domain/ranking'
import { hideSmall, reachText } from '@/domain/reach'
import { signupBand } from '@/domain/signups'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { routing } from '@/server/runtime'
import { FEW_AREAS } from '@/server/services/businesses'
import { getInsights, planningDate, type AreaInsight, type Business } from '@/server/services/insights'
import { calendarFor, type Job } from '@/server/services/jobs'
import { syncAction } from './actions'
import { Calendar, planHref } from './calendar'
import { Day } from './day'
import { JobForm } from './job-form'
import { Planner, type PlannerArea } from './planner'
import { findAreasAction } from './settings/actions'

export const metadata: Metadata = { title: 'Your calendar' }

const ADVICE: Record<Action, string> = {
  email: 'Email',
  flyers: 'Flyers',
  both: 'Email and flyers',
  wait: 'Wait',
}

/** Waiting is the lightest step. The rest are shaded by expected earnings compared with the best area. */
function shadeOf(area: AreaInsight, bestCents: number): Shade {
  if (area.action === 'wait') return 1
  return (2 +
    Math.round(3 * Math.min(1, Math.max(0, area.expectedProfitCents / Math.max(1, bestCents))))) as Shade
}

function toPlannerArea(a: AreaInsight, bestCents: number, shop: Business): PlannerArea {
  const reach = reachText([{ label: a.label, people: hideSmall(a.eligible) }])
  return {
    id: a.areaId,
    label: a.label,
    center: a.center,
    boundary: a.boundary,
    shade: shadeOf(a, bestCents),
    number: a.rank,
    milesAway: milesBetween({ lat: shop.baseLat, lon: shop.baseLon }, a.center),
    signupShade: signupBand(a.signedUp),
    signups: a.hasSmallCount ? 'Fewer than 5' : `${a.signedUp} signed up`,
    advice: ADVICE[a.action],
    canOpen: a.action !== 'wait',
    reason: a.reason,
    summary: `${Math.round(a.roundTripMinutes / 2)} minutes away, ${a.hasSmallCount ? 'fewer than 5' : a.signedUp} signed up`,
    // The usual wording counts responses, which would describe a group we said was too small to count.
    change: a.change && a.hasSmallCount ? `${a.moved > 0 ? 'Up' : 'Down'} since the last sync.` : a.change,
    alertNote: a.hasSmallCount
      ? 'Fewer than 5 people will get an alert, so plan on flyers too.'
      : reach
        ? `${reach} will get an alert.`
        : 'Nobody there can be alerted that week, so plan on flyers.',
    steps: [
      ...rankingSteps(a, shop),
      ['Joined your blocks', a.ownJoins === 0 ? 'No homes yet.' : `${plural(a.ownJoins, 'home')} so far.`],
    ],
  }
}

interface Query {
  date?: string
  month?: string
  job?: string
  add?: string
  sync?: string
  areas?: string
}

export default async function PlanPage({ searchParams }: { searchParams: Promise<Query> }) {
  const shop = await requireBusiness()
  const query = await searchParams
  const today = localDate(new Date())
  const suggested = planningDate(db, shop.id)
  const isPicked = isDay(query.date)
  const date = isPicked ? query.date! : suggested
  // A day that is over, or too close, cannot take a new block, so the ranking answers for the next good one.
  const rankedFor = date >= firstBlockDay(today) ? date : suggested
  const month = isMonth(query.month) ? query.month : monthOf(date)

  const { areas, syncedAt } = await getInsights(db, routing, shop, new Date(), rankedFor)
  const best = areas[0]?.expectedProfitCents ?? 0
  const risen = areas.find((a) => a.moved > 0 && !a.hasSmallCount)

  const shown = calendarFor(db, shop.id, `${month}-01`, monthDays(month).at(-1)!)
  const day = calendarFor(db, shop.id, date, date)
  const canOpen = (job: Job) => !job.dealId && job.serviceDate >= firstBlockDay(today)
  const chosen = (
    day.jobs.find((j) => j.job.id === query.job && canOpen(j.job)) ?? day.jobs.find((j) => canOpen(j.job))
  )?.job
  const entries = [
    ...shown.blocks.map(({ deal, label }) => ({
      id: deal.id,
      date: deal.serviceDate,
      state: deal.state,
      title: label,
    })),
    ...shown.jobs.map(({ job }) => ({
      id: job.id,
      date: job.serviceDate,
      state: null,
      title: job.customerName,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const pinned = [...new Map([...shown.jobs, ...day.jobs].map(({ job }) => [job.id, job])).values()]

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 pb-5">
        <h1 className="text-2xl sm:text-3xl">Your calendar</h1>
        <form action={syncAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-slate">
            {syncedAt
              ? `Last synced ${syncedAt.toLocaleString('en-US', { timeZone: TIME_ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
              : 'Not synced yet'}
          </p>
          <Button type="submit">Refresh responses</Button>
        </form>
      </div>

      {query.sync === 'failed' && (
        <div className="mb-5">
          <Notice tone="error">
            Could not read responses from Klaviyo. The ranking below uses the last sync. Try again in a
            minute.
          </Notice>
        </div>
      )}
      {risen && (
        <div className="mb-5">
          <Notice>
            <strong>{risen.label}</strong> is now number {risen.rank}. {risen.change}
          </Notice>
        </div>
      )}

      {areas.length < FEW_AREAS && (
        <form action={findAreasAction} className="mb-6 border-t-2 border-asphalt py-6">
          <h2 className="text-xl">
            {areas.length === 0 ? 'No neighborhoods to rank yet' : 'Only a few neighborhoods to compare'}
          </h2>
          <p className="mt-2 mb-4 max-w-[60ch]">
            {query.areas === 'failed'
              ? 'The Census map service did not answer. Your shop is saved, so try again in a minute.'
              : query.areas === 'none'
                ? `We found nothing around ${shop.serviceZip} within ${plural(shop.serviceRadiusMiles, 'mile')} of your shop. Check the ZIP and travel radius in your shop settings.`
                : `We can look for neighborhoods around ${shop.serviceZip}, within ${plural(shop.serviceRadiusMiles, 'mile')} of your shop.`}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button look={areas.length === 0 ? 'main' : 'plain'} type="submit">
              Find neighborhoods
            </Button>
            <Link
              href="/business/settings"
              className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
            >
              Shop settings
            </Link>
          </div>
        </form>
      )}
      <Planner
        areas={areas.map((a) => toPlannerArea(a, best, shop))}
        shop={{ lat: shop.baseLat, lon: shop.baseLon, radiusMiles: shop.serviceRadiusMiles }}
        jobs={pinned.map((j) => ({
          id: j.id,
          lat: j.lat,
          lon: j.lon,
          label: `Your job: ${j.customerName}, ${j.address}`,
          isChosen: isPicked && j.id === chosen?.id,
        }))}
        date={rankedFor}
        dateLabel={showDate(rankedFor)}
        chosenJob={chosen ? { id: chosen.id, areaId: chosen.areaId } : null}
        focus={{
          key: isPicked ? `${date}:${chosen?.id ?? ''}` : '',
          areaId: isPicked ? (chosen?.areaId ?? day.blocks[0]?.deal.areaId ?? null) : null,
        }}
      >
        <Calendar
          month={month}
          chosen={date}
          picked={isPicked ? date : undefined}
          today={today}
          entries={entries}
        />
        {query.add === 'job' ? (
          <div className="mt-5 bg-paper px-4 py-4">
            <JobForm
              key={date}
              date={date < today ? suggested : date}
              today={today}
              cancelHref={planHref({ ...(isPicked && { date }), month })}
            />
          </div>
        ) : (
          <Day date={date} plan={day} chosenJobId={chosen?.id} today={today} canOpen={canOpen} />
        )}
      </Planner>
      <p className="mt-6 max-w-[70ch] text-sm text-slate">
        Ranked by what a day there should earn after crew time. We use sign-ups, drive time and responses,
        never income, age or race.
      </p>
    </>
  )
}
