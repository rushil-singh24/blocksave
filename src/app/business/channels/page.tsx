import type { Metadata } from 'next'
import Link from 'next/link'
import { MIN_ALERTS_TO_COMPARE, MIN_FLYERS_TO_COMPARE } from '@/domain/config'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { channelsByArea, type AreaChannels } from '@/server/services/channels'

export const metadata: Metadata = { title: 'Email or flyers' }

function verdict(a: AreaChannels): string {
  if (a.verdict === 'not_enough') return 'Not enough data to compare.'
  if (a.verdict === 'unclear') return 'No clear difference between email and flyers yet.'
  const email = `${a.emailJoins} of ${a.alerts} alerts led to a join`,
    flyers = `${a.flyerJoins} of ${a.flyers} flyers`
  return a.verdict === 'email'
    ? `Email works better here: ${email}, against ${flyers}.`
    : `Flyers work better here: ${flyers} led to a join, against ${a.emailJoins} of ${a.alerts} alerts.`
}

const percent = (rate: number) => `${rate > 0 && rate < 0.01 ? 'Under 1' : Math.round(rate * 100)}%`
const cell = 'py-2 pl-3 text-right tabular-nums'

function Area({ area: a }: { area: AreaChannels }) {
  const rate = (value: number | null, sent: number | null) =>
    value !== null ? percent(value) : sent === 0 ? 'None' : 'Too few'
  return (
    <tbody className="border-b border-control">
      <tr>
        <th scope="rowgroup" colSpan={5} className="pt-5 pb-1 text-left font-normal">
          <span className="block font-sign text-lg font-bold">{a.label}</span>
          <span className={a.verdict === 'email' || a.verdict === 'flyers' ? 'font-semibold' : 'text-slate'}>
            {verdict(a)}
          </span>
        </th>
      </tr>
      <tr className="border-b border-curb">
        <th scope="row" className="py-2 text-left font-normal">
          Email
        </th>
        <td className={cell}>{a.alerts ?? 'Fewer than 5'}</td>
        <td className={`${cell} text-slate`}>n/a</td>
        <td className={cell}>{a.emailJoins}</td>
        <td className={`${cell} font-bold`}>{rate(a.emailRate, a.alerts)}</td>
      </tr>
      <tr className="[&>*]:pb-4">
        <th scope="row" className="py-2 text-left font-normal">
          Flyers
        </th>
        <td className={cell}>{a.flyers}</td>
        <td className={cell}>
          {a.flyerScans}
          {a.scanRate !== null && ` (${percent(a.scanRate)})`}
        </td>
        <td className={cell}>{a.flyerJoins}</td>
        <td className={`${cell} font-bold`}>{rate(a.flyerRate, a.flyers)}</td>
      </tr>
    </tbody>
  )
}

export default async function ChannelsPage() {
  const shop = await requireBusiness()
  const areas = channelsByArea(db, shop.id)
  return (
    <div className="max-w-3xl">
      <Link
        href="/business/dashboard"
        className="mt-2 inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
      >
        Back to dashboard
      </Link>
      <h1 className="pt-2 text-2xl sm:text-3xl">Email or flyers</h1>
      <p className="mt-2 mb-6 max-w-[60ch] text-slate">
        Which one brings homes to your blocks, neighborhood by neighborhood.
        {shop.isSimulated && ' These are simulated results.'}
      </p>
      {areas.length === 0 ? (
        <p className="border-t-2 border-asphalt py-6">
          Nothing to compare yet.{' '}
          <Link href="/business" className="font-semibold text-sign underline">
            Go to your calendar
          </Link>{' '}
          to open your first block.
        </p>
      ) : (
        <table className="w-full border-collapse max-sm:text-sm">
          <caption className="sr-only">Alerts and flyers sent, scanned and joined, by neighborhood</caption>
          <thead className="border-b-2 border-asphalt text-sm text-slate">
            <tr>
              <th scope="col" className="py-2 text-left align-bottom font-semibold">
                Sent by
              </th>
              {['Sent out', 'Scanned', 'Joined', 'Join rate'].map((h) => (
                <th key={h} scope="col" className="py-2 pl-3 text-right align-bottom font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {areas.map((a) => (
            <Area key={a.areaId} area={a} />
          ))}
        </table>
      )}
      <p className="mt-6 max-w-[70ch] text-sm text-slate">
        We give a rate after {MIN_ALERTS_TO_COMPARE} alerts or {MIN_FLYERS_TO_COMPARE} flyers, and name a
        winner only when the gap is unlikely to be chance. Blocks with fewer than 5 alerts are left out of the
        email rows, to protect privacy. A customer you booked outside BlockSave is not counted. Join rate is
        homes joined for each alert or flyer. It does not count what printing costs.
      </p>
    </div>
  )
}
