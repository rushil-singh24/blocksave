import Link from 'next/link'
import { buttonClass } from '@/components/button'
import { DealStateLabel } from '@/components/deal-state'
import { showDate, showTime } from '@/domain/dates'
import type { calendarFor } from '@/server/services/jobs'
import { planHref } from './calendar'
import { RemoveJob } from './job-form'

type DayPlan = ReturnType<typeof calendarFor>
type DayJob = DayPlan['jobs'][number]['job']

function whyNoBlock(job: DayJob, today: string): string | null {
  if (job.dealId) return 'Its block did not go ahead. This job still does, at your usual price.'
  if (job.serviceDate < today) return null
  return 'This is too soon to open a block. Neighbors need at least a day to answer.'
}

/** Everything on one day, with the one thing to do next. */
export function Day({
  date,
  plan,
  chosenJobId,
  today,
  canOpen,
}: {
  date: string
  plan: DayPlan
  chosenJobId?: string
  today: string
  canOpen: (job: DayJob) => boolean
}) {
  const isEmpty = plan.jobs.length + plan.blocks.length === 0
  return (
    <section aria-labelledby="day" className="mt-5 bg-paper px-4 pt-4 pb-2">
      <h2 id="day" className="text-xl">
        {showDate(date)}
      </h2>
      {isEmpty && (
        <p className="mt-1">
          {date < today
            ? 'Nothing was booked.'
            : 'Nothing booked. Add a job, or choose a neighborhood under “Where to go next”.'}
        </p>
      )}
      <ul className="divide-y divide-curb">
        {plan.blocks.map(({ deal, label }) => (
          <li key={deal.id} className="py-3">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Link
                href={`/business/deals/${deal.id}`}
                className="font-sign text-lg font-bold text-sign underline underline-offset-4"
              >
                Block on {label}
              </Link>
              <DealStateLabel state={deal.state} />
            </p>
            <p className="text-sm text-slate">
              {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}
            </p>
          </li>
        ))}
        {plan.jobs.map(({ job, label }) => {
          const reason = canOpen(job) ? null : whyNoBlock(job, today)
          return (
            <li key={job.id} className="py-3">
              <p>
                <Link
                  scroll={false}
                  href={planHref({ date, job: job.id })}
                  className="font-sign text-lg font-bold underline-offset-4 hover:underline"
                >
                  {job.customerName}
                </Link>
                , {label}
              </p>
              <p className="text-sm text-slate">
                {showTime(job.windowStart)} to {showTime(job.windowEnd)}, {job.address}. Booked outside
                BlockSave.
              </p>
              {reason && <p className="mt-1">{reason}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1">
                {canOpen(job) && (
                  <Link
                    href={`/business/deals/new?job=${job.id}`}
                    className={buttonClass(job.id === chosenJobId ? 'main' : 'plain')}
                  >
                    Open a block around this job
                  </Link>
                )}
                {!job.dealId && <RemoveJob jobId={job.id} customer={job.customerName} />}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
