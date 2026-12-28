import type { Metadata } from 'next'
import Link from 'next/link'
import { Button } from '@/components/button'
import { plural } from '@/components/format'
import { Notice } from '@/components/notice'
import type { Shade } from '@/components/street-map'
import { MIN_ALERTS_TO_COMPARE, PRIVACY_FLOOR, TIME_ZONE } from '@/domain/config'
import { showShortDate, weekOf } from '@/domain/dates'
import type { Action } from '@/domain/ranking'
import { signupBand } from '@/domain/signups'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { routing } from '@/server/runtime'
import { FEW_AREAS } from '@/server/services/businesses'
import { getInsights, planningDate, upcomingWeeks, type AreaInsight } from '@/server/services/insights'
import { syncAction } from './actions'
import { Planner, type PlannerArea } from './planner'
import { findAreasAction } from './settings/actions'

export const metadata: Metadata = { title: 'Where to work next' }

const ADVICE: Record<Action, string> = { email: 'Email', flyers: 'Flyers', both: 'Email and flyers', wait: 'Wait' }

/** Waiting is the lightest step. The rest are shaded by expected earnings compared with the best area. */
function shadeOf(area: AreaInsight, bestCents: number): Shade {
  if (area.action === 'wait') return 1
  return (2 + Math.round(3 * Math.min(1, Math.max(0, area.expectedProfitCents / Math.max(1, bestCents))))) as Shade
}

function toPlannerArea(a: AreaInsight, bestCents: number): PlannerArea {
  const responded = a.alerted === 0 ? 'No alerts yet' : a.alerted < MIN_ALERTS_TO_COMPARE ? `${a.engaged}, too few to compare` : `${Math.round((a.engaged / a.alerted) * 100)}%`
  return {
    id: a.areaId, label: a.label, center: a.center, boundary: a.boundary, shade: shadeOf(a, bestCents), number: a.rank,
    signupShade: signupBand(a.signedUp), signups: a.hasSmallCount ? 'Fewer than 5' : `${a.signedUp} signed up`,
    advice: ADVICE[a.action], canOpen: a.action !== 'wait', reason: a.reason,
    // The usual wording counts responses, which would describe a group we said was too small to count.
    change: a.change && a.hasSmallCount ? `${a.moved > 0 ? 'Up' : 'Down'} since the last sync.` : a.change,
    alertNote: a.hasSmallCount ? 'Fewer than 5 people will get an alert, so plan on flyers too.' : a.eligible === 0 ? 'Nobody there can be alerted that week, so plan on flyers.' : a.eligible < PRIVACY_FLOOR ? 'Fewer than 5 people will get an alert.' : `${plural(a.eligible, 'person', 'people')} will get an alert.`,
    facts: [
      ['Homes', String(a.homes)],
      ['Drive', `${Math.round(a.roundTripMinutes / 2)} min${a.isEstimate ? ' (est.)' : ''}`],
      ['Signed up', a.hasSmallCount ? 'Fewer than 5' : String(a.signedUp)],
      ['Alerts sent', a.hasSmallCount ? 'Hidden' : String(a.alerted)],
      ['Responded', a.hasSmallCount ? 'Hidden' : responded],
      ['Active lately', a.hasSmallCount ? 'Hidden' : a.lately > 0 && a.lately < PRIVACY_FLOOR ? 'Fewer than 5' : String(a.lately)],
      ['Joined so far', String(a.joins)],
      ['Flyer scans', a.flyersHandedOut ? `${a.flyerScans} of ${a.flyersHandedOut}` : String(a.flyerScans)],
    ],
  }
}

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ week?: string; sync?: string; areas?: string }> }) {
  const shop = await requireBusiness()
  const weeks = upcomingWeeks(db, shop.id)
  const { week: asked, sync, areas: lookup } = await searchParams
  const date = weeks.find((w) => w.monday === asked)?.workDay ?? planningDate(db, shop.id)
  const week = weekOf(date).start
  const { areas, syncedAt } = await getInsights(db, routing, shop, new Date(), date)
  const booked = weeks.find((w) => w.monday === week)?.booked ?? []
  const best = areas[0]?.expectedProfitCents ?? 0

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-4 pb-5">
        <h1 className="text-2xl sm:text-3xl">Where to work next</h1>
        <form action={syncAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-sm text-slate">{syncedAt ? `Last synced ${syncedAt.toLocaleString('en-US', { timeZone: TIME_ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}</p>
          <Button type="submit">Refresh responses</Button>
        </form>
      </div>

      {sync === 'failed' && <div className="mb-5"><Notice tone="error">Could not read responses from Klaviyo. The ranking below uses the last sync. Try again in a minute.</Notice></div>}

      <nav aria-label="Week to plan" className="-mx-5 overflow-x-auto px-5 pb-6 sm:mx-0 sm:px-0">
        <ul className="grid min-w-[52rem] grid-cols-8 gap-px border-y-2 border-asphalt bg-curb">
          {weeks.map((w) => (
            <li key={w.monday} className="bg-fog">
              <Link href={`/business?week=${w.monday}`} scroll={false} aria-current={w.monday === week ? 'date' : undefined} className="block h-full px-3 py-2 hover:bg-paper aria-[current]:bg-sign aria-[current]:text-paper">
                <span className="block font-sign text-lg leading-tight font-bold">{showShortDate(w.monday)}</span>
                <span className="block truncate text-sm">{w.booked[0] ? w.booked[0].label.split(',')[0] : 'Free'}{w.booked.length > 1 ? ` +${w.booked.length - 1}` : ''}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {booked.length > 0 && (
        <p className="mb-5 border-l-4 border-sign bg-paper px-4 py-3">
          Already booked this week: {booked.map((b, i) => <span key={b.dealId}>{i > 0 && '; '}<Link href={`/business/deals/${b.dealId}`} className="font-semibold text-sign underline underline-offset-4">{b.label}</Link></span>)}. Homes that joined are left out of the counts below.
        </p>
      )}

      {areas.length < FEW_AREAS && (
        <form action={findAreasAction} className="mb-6 border-t-2 border-asphalt py-6">
          <h2 className="text-xl">{areas.length === 0 ? 'No neighborhoods to rank yet' : 'Only a few neighborhoods to compare'}</h2>
          <p className="mt-2 mb-4 max-w-[60ch]">
            {lookup === 'failed' ? 'The Census map service did not answer. Your shop is saved, so try again in a minute.'
              : lookup === 'none' ? `We found nothing around ${shop.serviceZip} within ${plural(shop.serviceRadiusMiles, 'mile')} of your shop. Check the ZIP and travel radius in your shop settings.`
              : `We can look for neighborhoods around ${shop.serviceZip}, within ${plural(shop.serviceRadiusMiles, 'mile')} of your shop.`}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button look={areas.length === 0 ? 'main' : 'plain'} type="submit">Find neighborhoods</Button>
            <Link href="/business/settings" className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4">Shop settings</Link>
          </div>
        </form>
      )}
      {areas.length > 0 && (
        <Planner key={week} areas={areas.map((a) => toPlannerArea(a, best))} shop={{ lat: shop.baseLat, lon: shop.baseLon, radiusMiles: shop.serviceRadiusMiles }} week={week} />
      )}
      <p className="mt-6 max-w-[70ch] text-sm text-slate">Ranked by what a day there should earn after crew time. We use home counts, drive time and responses, never income, age or race.</p>
    </>
  )
}
