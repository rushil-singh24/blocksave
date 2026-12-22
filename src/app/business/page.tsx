import type { Metadata } from 'next'
import Link from 'next/link'
import { Button, buttonClass } from '@/components/button'
import { MIN_ALERTS_TO_COMPARE, TIME_ZONE } from '@/domain/config'
import { showDate, weekOf } from '@/domain/dates'
import type { Action } from '@/domain/ranking'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { routing } from '@/server/runtime'
import { getInsights } from '@/server/services/insights'
import { syncAction } from './actions'

export const metadata: Metadata = { title: 'Where to work next' }

const ADVICE: Record<Action, string> = { email: 'Send email', flyers: 'Hand out flyers', both: 'Email and flyers', wait: 'Wait' }

export default async function InsightsPage() {
  const shop = await requireBusiness()
  const { areas, planningDate, syncedAt } = await getInsights(db, routing, shop)
  const [best, ...rest] = areas

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 py-6">
        <div>
          <h1 className="text-2xl sm:text-3xl">Where to work next</h1>
          <p className="mt-2 text-slate">Planning the week of {showDate(weekOf(planningDate).start)} for {shop.name}</p>
        </div>
        <form action={syncAction} className="flex items-center gap-4">
          <p className="text-sm text-slate">{syncedAt ? `Last synced ${syncedAt.toLocaleString('en-US', { timeZone: TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })}` : 'Not synced yet'}</p>
          <Button type="submit">Refresh responses</Button>
        </form>
      </div>
      {!best && <p className="border-t-2 border-asphalt py-6">No neighborhoods within {shop.serviceRadiusMiles} miles of your shop yet.</p>}
      <ol className="border-t-2 border-asphalt">
        {[best, ...rest].filter((a) => a !== undefined).map((a) => (
          <li key={a.areaId} className="grid gap-x-6 gap-y-3 border-b border-control py-5 md:grid-cols-[2.5rem_1fr_auto] md:items-start">
            <span className="font-sign text-2xl leading-none font-black tabular-nums text-sign" aria-label={`Number ${a.rank}`}>{a.rank}</span>
            <div>
              <h2 className="text-xl">{a.label}</h2>
              <p className="mt-1 max-w-[64ch]">{a.reason}</p>
              {a.change && <p className="mt-1 font-semibold text-sign">{a.change}</p>}
              <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate tabular-nums">
                {[
                  ['Homes', a.homes],
                  ['Signed up', a.hasSmallCount ? 'fewer than 5' : a.signedUp],
                  ['Alerts', a.hasSmallCount ? 'hidden' : a.alerted],
                  ['Responded', a.hasSmallCount ? 'hidden' : a.alerted < MIN_ALERTS_TO_COMPARE ? `${a.engaged} (too few to compare)` : `${Math.round((a.engaged / a.alerted) * 100)}%`],
                  ['Joined', a.joins],
                  ['Flyer scans', a.flyersHandedOut ? `${a.flyerScans} of ${a.flyersHandedOut}` : a.flyerScans],
                  ['Drive', `${Math.round(a.roundTripMinutes / 2)} min${a.isEstimate ? ' (estimate)' : ''}`],
                ].map(([k, v]) => <div key={k}><dt className="inline">{k}: </dt><dd className="inline font-semibold text-asphalt">{v}</dd></div>)}
              </dl>
            </div>
            <div className="flex items-center gap-4 md:flex-col md:items-end">
              <span className="font-semibold">{ADVICE[a.action]}</span>
              {a.action !== 'wait' && <Link href={`/business/deals/new?area=${a.areaId}`} className={buttonClass(a.rank === 1 ? 'main' : 'plain')}>Open a block here</Link>}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 max-w-[70ch] text-sm text-slate">Ranked by what a day there should earn after crew time. We use home counts, drive time and responses, never income, age or race.</p>
    </>
  )
}
