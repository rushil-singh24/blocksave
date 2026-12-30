import Link from 'next/link'
import { buttonClass } from '@/components/button'
import type { DealState } from '@/domain/deal-state'
import { addMonths, monthDays, showDate, showMonth } from '@/domain/dates'

export interface CalendarEntry {
  id: string
  date: string
  /** Null for a job booked outside BlockSave. */
  state: DealState | null
  /** The customer for a job, the neighborhood for a block. */
  title: string
}

const STATE: Record<DealState, string> = {
  draft: 'Draft',
  open: 'Open',
  confirmed: 'Confirmed',
  completed: 'Completed',
  not_filled: 'Not filled',
  cancelled: 'Cancelled',
}
const inWords = (e: CalendarEntry) =>
  e.state ? `Block, ${STATE[e.state].toLowerCase()}` : 'Job, booked outside BlockSave'

/** Keeps the parts of the plan that are in the address, so a page can be refreshed or shared as it is. */
export const planHref = (query: { date?: string; month?: string; job?: string; add?: string }) =>
  `/business?${new URLSearchParams(query)}`

const step =
  'inline-grid h-11 w-9 place-items-center sm:w-11 rounded-control font-sign text-2xl font-bold text-sign hover:bg-paper'

function Chip({ entry }: { entry: CalendarEntry }) {
  const look = !entry.state
    ? 'border-asphalt bg-paper'
    : entry.state === 'open' || entry.state === 'confirmed'
      ? 'border-sign bg-sign text-paper'
      : 'border-control'
  return (
    <span
      className={`mt-0.5 block rounded-control border px-0.5 text-sm leading-[1.2] tracking-tight ${look}`}
      aria-hidden="true"
    >
      <span className="block font-semibold">{entry.state ? 'Block' : 'Job'}</span>
      <span className="block truncate max-sm:hidden">
        {entry.state ? STATE[entry.state] : entry.title.split(' ')[0]}
      </span>
    </span>
  )
}

/** `picked` is the day the owner chose, if any, so looking at another month does not choose one for them. */
export function Calendar({
  month,
  chosen,
  picked,
  today,
  entries,
}: {
  month: string
  chosen: string
  picked?: string
  today: string
  entries: CalendarEntry[]
}) {
  const keep = picked && { date: picked }
  const days = monthDays(month)
  const boxes = [...days, ...Array<null>((7 - (days.length % 7)) % 7).fill(null)]
  return (
    <section aria-labelledby="month">
      <div className="flex flex-wrap items-center gap-1">
        <h2 id="month" className="text-lg whitespace-nowrap sm:mr-1 sm:text-xl" aria-live="polite">
          {showMonth(month)}
        </h2>
        <Link
          scroll={false}
          href={planHref({ ...keep, month: addMonths(month, -1) })}
          aria-label="Previous month"
          className={step}
        >
          &lsaquo;
        </Link>
        <Link
          scroll={false}
          href={planHref({ ...keep, month: addMonths(month, 1) })}
          aria-label="Next month"
          className={step}
        >
          &rsaquo;
        </Link>
        <Link
          scroll={false}
          href={planHref({ ...keep, month, add: 'job' })}
          className={`ml-auto whitespace-nowrap max-sm:px-3 ${buttonClass()}`}
        >
          Add a job
        </Link>
      </div>
      <div
        aria-hidden="true"
        className="mt-2 grid grid-cols-7 border-b-2 border-asphalt pb-1 text-sm text-slate"
      >
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <span key={d} className="px-1.5">
            {d}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-px border-b border-curb bg-curb">
        {boxes.map((date, i) => {
          if (!date) return <li key={`empty-${i}`} aria-hidden="true" className="bg-fog" />
          const here = entries.filter((e) => e.date === date)
          return (
            <li key={date} className="min-w-0 bg-fog">
              <Link
                scroll={false}
                href={planHref({ date })}
                aria-current={date === chosen ? 'date' : undefined}
                className={`block h-full min-h-11 p-[3px] hover:bg-paper focus-visible:relative focus-visible:z-10 aria-[current]:bg-paper aria-[current]:outline-3 aria-[current]:-outline-offset-3 aria-[current]:outline-asphalt ${date < today ? 'text-slate' : ''}`}
              >
                <span className="sr-only">
                  {[
                    `${showDate(date)}${date === today ? ', today' : ''}`,
                    ...here.map((e) => `${inWords(e)}, ${e.title}`),
                  ].join('. ')}
                </span>
                <span
                  aria-hidden="true"
                  className={`block px-1 font-sign leading-tight tabular-nums ${date === today ? 'font-black underline decoration-2 underline-offset-2' : 'font-bold'}`}
                >
                  {Number(date.slice(8))}
                </span>
                <span aria-hidden="true">
                  {here.slice(0, 2).map((e) => (
                    <Chip key={e.id} entry={e} />
                  ))}
                </span>
                {here.length > 2 && (
                  <span className="text-sm" aria-hidden="true">
                    +{here.length - 2}
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ol>
      {/* A phone has no room for a state inside each day, so it gets them as a list. */}
      {entries.length > 0 && (
        <ul className="mt-2 sm:hidden">
          {entries.map((e) => (
            <li key={e.id}>
              <Link
                scroll={false}
                href={planHref({ date: e.date, ...(!e.state && { job: e.id }) })}
                className="grid min-h-11 grid-cols-[2rem_1fr] items-center border-b border-curb py-1.5 text-sm"
              >
                <span className="font-sign text-lg font-bold tabular-nums">{Number(e.date.slice(8))}</span>
                <span>
                  <strong>{inWords(e)}</strong>
                  <br />
                  {e.title}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
