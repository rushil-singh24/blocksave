import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { buttonClass } from '@/components/button'
import { money, plural } from '@/components/format'
import { MIN_ALERTS_TO_COMPARE, MIN_COMPANIES_TO_SHOW } from '@/domain/config'
import { showShortDate } from '@/domain/dates'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import {
  acrossBlockSave,
  ownResults,
  type Customer,
  type Month,
  type OwnArea,
  type OwnResults,
  type Shared,
} from '@/server/services/dashboard'
import { showMinutes } from '@/server/services/route-plan'

export const metadata: Metadata = { title: 'Dashboard' }

const CAME_FROM = {
  email: 'Email alert',
  flyer: 'Flyer',
  link: 'Shared link',
  customer: 'Booked outside BlockSave',
} as const
const PAGE_SIZE = 10
const MONTHS = 6

const textLink = 'inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4'
const head = 'py-2 text-left align-bottom font-semibold'
const headNumber = 'py-2 pl-3 text-right align-bottom font-semibold'
const cell = 'py-3 pl-4 align-top'
const number = 'py-3 pl-3 text-right align-top tabular-nums'

/** Leaves the year out while it is obvious. */
const shortDate = (date: string) =>
  date.startsWith(String(new Date().getFullYear()))
    ? showShortDate(date)
    : `${showShortDate(date)}, ${date.slice(0, 4)}`
const monthName = (month: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' }).format(
    new Date(`${month}-01T00:00:00Z`),
  )

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-xl">{title}</h2>
      {note && <p className="mt-1 max-w-[65ch] text-slate">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Totals({ own }: { own: OwnResults }) {
  const { filled, opened, stillOpen } = own.blocks
  const visited = own.areas.filter((a) => a.visits > 0).length
  const rows: [string, string, string][] = [
    ['Revenue', money(own.revenueCents), `From ${plural(own.blocks.completed, 'completed block')}`],
    ['Homes served', String(own.homes), 'On your blocks'],
    ['Crew time saved', showMinutes(own.savedMinutes), 'Estimate, against separate trips'],
    ['Neighborhoods visited', String(visited), 'With at least one home served'],
    [
      'Blocks filled',
      `${filled} of ${opened}`,
      stillOpen ? `${stillOpen} still open` : 'Reached enough homes',
    ],
  ]
  return (
    <dl className="mt-6 grid grid-cols-2 gap-x-6 border-t-2 border-asphalt lg:grid-cols-5">
      {rows.map(([label, value, note], i) => (
        <div
          key={label}
          className={`flex flex-col border-b border-curb py-4 ${i === 0 ? 'max-lg:col-span-2' : ''}`}
        >
          <dt className="font-semibold">{label}</dt>
          <dd
            className={`mt-1 font-sign text-2xl font-extrabold tabular-nums ${i === 0 ? '' : 'max-sm:text-xl'}`}
          >
            {value}
          </dd>
          <dd className="text-sm text-slate">{note}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One bar for each month, with its value written beside it, so nothing depends on reading a scale. */
function Months({ months }: { months: Month[] }) {
  const most = Math.max(...months.map((m) => m.revenueCents))
  return (
    <ul className="border-t-2 border-asphalt pt-2">
      {months.map((m) => (
        <li key={m.month} className="grid grid-cols-[6rem_1fr] items-center gap-x-3 py-1.5">
          <span>{monthName(m.month)}</span>
          <span className="flex items-center gap-x-2">
            {m.homes > 0 && (
              <span
                aria-hidden="true"
                className="h-5 rounded-r-control bg-sign"
                style={{ width: `${(m.revenueCents / most) * 50}%` }}
              />
            )}
            <span className="whitespace-nowrap tabular-nums">
              {m.homes ? (
                <>
                  <strong>{money(m.revenueCents)}</strong>{' '}
                  <span className="text-sm text-slate">{plural(m.homes, 'home')}</span>
                </>
              ) : (
                <span className="text-slate">No visits</span>
              )}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function response(a: OwnArea): string {
  if (a.alerts === null) return 'Fewer than 5 alerts'
  if (a.alerts === 0) return 'No alerts yet'
  return a.responseRate === null
    ? 'Too few to compare'
    : `${Math.round(a.responseRate * 100)}% of ${a.alerts} alerts`
}

function Neighborhoods({ areas }: { areas: OwnArea[] }) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">Your neighborhoods, highest revenue first</caption>
      <thead className="border-b-2 border-asphalt text-sm text-slate">
        <tr>
          <th scope="col" className={head}>
            Neighborhood
          </th>
          <th scope="col" className={headNumber}>
            Visits
          </th>
          <th scope="col" className={headNumber}>
            Homes
          </th>
          <th scope="col" className={headNumber}>
            Revenue
          </th>
          <th scope="col" className={`${headNumber} max-md:hidden`}>
            Responded
          </th>
          <th scope="col" className={`${headNumber} max-md:hidden`}>
            Last visit
          </th>
        </tr>
      </thead>
      <tbody>
        {areas.map((a) => (
          <tr key={a.areaId} className="border-b border-curb">
            <th scope="row" className="py-3 text-left font-normal">
              <span className="font-semibold">{a.label}</span>
              <span className="block text-sm text-slate md:hidden">
                {a.lastVisit ? `Last visit ${shortDate(a.lastVisit)}` : 'Not visited yet'}
                <br />
                {a.alerts && a.responseRate !== null ? `${response(a)} responded` : response(a)}
              </span>
            </th>
            <td className={number}>{a.visits}</td>
            <td className={number}>{a.homes}</td>
            <td className={`${number} font-bold`}>{money(a.revenueCents)}</td>
            <td className={`${number} max-md:hidden ${a.responseRate === null ? 'text-slate' : ''}`}>
              {response(a)}
            </td>
            <td className={`${number} max-md:hidden ${a.lastVisit ? '' : 'text-slate'}`}>
              {a.lastVisit ? shortDate(a.lastVisit) : 'Not yet'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Customers({ customers, page }: { customers: Customer[]; page: number }) {
  const pages = Math.ceil(customers.length / PAGE_SIZE)
  const start = (page - 1) * PAGE_SIZE
  const shown = customers.slice(start, start + PAGE_SIZE)
  return (
    <>
      <table className="w-full border-collapse">
        <caption className="sr-only">Homes served on your blocks, newest first</caption>
        <thead className="border-b-2 border-asphalt text-sm text-slate">
          <tr>
            <th scope="col" className={head}>
              Home
            </th>
            <th scope="col" className={`${head} pl-4 max-md:hidden`}>
              Neighborhood
            </th>
            <th scope="col" className={`${head} pl-4 max-md:hidden`}>
              Came from
            </th>
            <th scope="col" className={`${head} pl-4 max-md:hidden`}>
              Served
            </th>
            <th scope="col" className={headNumber}>
              Paid
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => (
            <tr key={c.joinId} className="border-b border-curb">
              <th scope="row" className="py-3 text-left font-normal">
                <span className="font-semibold">{c.name}</span>
                <span className="block">{c.address}</span>
                <span className="block text-sm text-slate md:hidden">
                  {c.label}
                  <br />
                  {shortDate(c.servedOn)}. {CAME_FROM[c.channel]}
                </span>
              </th>
              <td className={`${cell} max-md:hidden`}>{c.label}</td>
              <td className={`${cell} max-md:hidden`}>{CAME_FROM[c.channel]}</td>
              <td className={`${cell} whitespace-nowrap max-md:hidden`}>
                <Link
                  href={`/business/deals/${c.dealId}/results`}
                  className="font-semibold text-sign underline underline-offset-4"
                >
                  {shortDate(c.servedOn)}
                </Link>
              </td>
              <td className={`${number} font-bold`}>{money(c.priceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {pages > 1 && (
        <nav aria-label="Past customers" className="mt-2 flex flex-wrap items-center gap-x-6">
          <span className="text-slate tabular-nums">
            {start + 1} to {start + shown.length} of {customers.length}
          </span>
          {page > 1 && (
            <Link href={`/business/dashboard?page=${page - 1}#customers`} className={textLink}>
              Newer
            </Link>
          )}
          {page < pages && (
            <Link href={`/business/dashboard?page=${page + 1}#customers`} className={textLink}>
              Older
            </Link>
          )}
        </nav>
      )}
    </>
  )
}

function Across({ shared }: { shared: Shared }) {
  return (
    <>
      {shared.areas.length > 0 && (
        <table className="w-full border-collapse">
          <caption className="sr-only">
            Work by all companies on BlockSave, by neighborhood, most homes first
          </caption>
          <thead className="border-b-2 border-asphalt text-sm text-slate">
            <tr>
              <th scope="col" className={head}>
                Neighborhood
              </th>
              <th scope="col" className={`${head} pl-4 max-md:hidden`}>
                Most common services
              </th>
              <th scope="col" className={headNumber}>
                Crew visits
              </th>
              <th scope="col" className={headNumber}>
                Homes served
              </th>
              <th scope="col" className={headNumber}>
                Companies
              </th>
            </tr>
          </thead>
          <tbody>
            {shared.areas.map((a) => (
              <tr key={a.areaId} className="border-b border-curb">
                <th scope="row" className="py-3 text-left font-normal">
                  <span className="font-semibold">{a.label}</span>
                  <span className="block text-sm text-slate md:hidden">{a.services.join(', ')}</span>
                </th>
                <td className={`${cell} max-md:hidden`}>{a.services.join(', ')}</td>
                <td className={number}>{a.visits}</td>
                <td className={number}>{a.homes}</td>
                <td className={number}>{a.companies}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shared.hidden.length > 0 && (
        <p className={`${shared.areas.length ? 'mt-3' : 'border-t-2 border-asphalt pt-4'} max-w-[75ch]`}>
          <strong>Not enough companies to show yet:</strong> {shared.hidden.join('; ')}.
        </p>
      )}
      {shared.areas.length + shared.hidden.length === 0 && (
        <p className="border-t-2 border-asphalt pt-4">There are no neighborhoods in your travel area yet.</p>
      )}
    </>
  )
}

function NothingYet({ own }: { own: OwnResults }) {
  const { opened, stillOpen } = own.blocks
  return (
    <div className="mt-6 border-t-2 border-asphalt pt-6">
      <p className="max-w-[60ch] text-lg">
        {opened === 0
          ? 'Your results will build up here: revenue, homes served, crew time saved and the neighborhoods that work best for you. Start by putting a job on your calendar and opening a block around it.'
          : `You have opened ${plural(opened, 'block')}${stillOpen ? `, and ${stillOpen} ${stillOpen === 1 ? 'is' : 'are'} still open` : ''}. Revenue and homes served appear here once you mark the homes on a block as served.`}
      </p>
      <p className="mt-5">
        <Link href={opened === 0 ? '/business' : '/business/deals'} className={buttonClass('main')}>
          {opened === 0 ? 'Go to your calendar' : 'See your blocks'}
        </Link>
      </p>
    </div>
  )
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const shop = await requireBusiness()
  const own = ownResults(db, shop.id)
  const shared = acrossBlockSave(db, shop)
  const asked = Number((await searchParams).page)
  const page = Number.isInteger(asked)
    ? Math.min(Math.max(asked, 1), Math.max(1, Math.ceil(own.customers.length / PAGE_SIZE)))
    : 1
  const months = own.months.slice(-MONTHS)

  return (
    <>
      <h1 className="pt-6 text-2xl sm:text-3xl">Dashboard</h1>
      <p className="mt-2 text-slate">
        What {shop.name} has earned on BlockSave.
        {shop.isSimulated && own.homes > 0 && ' These are simulated results.'}
      </p>
      {own.homes === 0 ? <NothingYet own={own} /> : <Totals own={own} />}

      {own.areas.length > 0 && (
        <Section
          title="Your neighborhoods"
          note={`Highest revenue first. We give a response rate after ${MIN_ALERTS_TO_COMPARE} alerts.`}
        >
          <Neighborhoods areas={own.areas} />
          <p className="mt-1">
            <Link href="/business/channels" className={textLink}>
              Compare email and flyers
            </Link>
          </p>
        </Section>
      )}

      {months.length > 1 && (
        <Section title="Revenue by month">
          <div className="max-w-2xl">
            <Months months={months} />
          </div>
        </Section>
      )}

      {own.homes > 0 && (
        <div id="customers" className="scroll-mt-4">
          <Section
            title="Past customers"
            note="Only homes you served on your own blocks. No other business can see this list."
          >
            <Customers customers={own.customers} page={page} />
          </Section>
        </div>
      )}

      <Section
        title="Across BlockSave"
        note={
          <>
            What all companies did together near you, your own work included. To keep each company’s business
            private, a neighborhood appears once at least {MIN_COMPANIES_TO_SHOW} companies besides yours have
            worked there.{shared.isSimulated && ' Includes simulated companies.'}
          </>
        }
      >
        <Across shared={shared} />
      </Section>
    </>
  )
}
