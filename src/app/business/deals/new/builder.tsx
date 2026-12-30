'use client'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { startTransition, useActionState, useId, useMemo, useState, type SubmitEvent } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { money } from '@/components/format'
import { Notice } from '@/components/notice'
import type { MapArea } from '@/components/street-map'
import { StreetStrip } from '@/components/street-strip'
import { useFirstError } from '@/components/use-first-error'
import { showDate, suggestedCutoff } from '@/domain/dates'
import { blockHopMinutes, type Point } from '@/domain/geo'
import { priceTable, rangeStarts, withOwnPrices, type PricingInput } from '@/domain/pricing'
import { centsFrom, WHOLE_DOLLARS } from '@/domain/money'
import { reachText, type Reach } from '@/domain/reach'
import { publishAction } from '../../actions'
import { Neighborhoods } from './neighborhoods'
import { dollars, Prices } from './prices'

const StreetMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false,
  loading: () => <div className="grid size-full place-items-center bg-curb text-slate">Loading the map</div>,
})

/** `people` is null when it is under 5, so the browser never gets that number. */
export interface BuilderArea extends Reach {
  id: string
  homes: number
  center: Point
  hopMinutes: number
  boundary: unknown
  driveMinutes: number
}

interface Props {
  job?: Point & { id: string; customerName: string }
  main: BuilderArea
  nearby: BuilderArea[]
  costs: Omit<PricingInput, 'customerShare' | 'hopMinutes'>
  minutesPerJob: number
  isEstimate: boolean
  serviceDate: string
  earliest: string
  today: string
  maxExtra: number
  defaults: {
    cutoffDate: string
    windowStart: string
    windowEnd: string
    minHomes: number
    maxHomes: number
    customerShare: number
  }
}

const MAX_HOMES = 12
const at = (a: BuilderArea) => ({ ...a.center, hopMinutes: a.hopMinutes })
const whole = (n: number, low: number, high: number) => Math.min(high, Math.max(low, Math.floor(n) || low))

export function DealBuilder({
  job,
  main,
  nearby,
  costs,
  minutesPerJob,
  isEstimate,
  serviceDate,
  earliest,
  today,
  maxExtra,
  defaults,
}: Props) {
  const router = useRouter()
  const [state, action, pending] = useActionState(publishAction, null)
  const form = useFirstError(state)
  const [extraIds, setExtraIds] = useState<string[]>([])
  const [share, setShare] = useState(defaults.customerShare)
  const [maxHomes, setMaxHomes] = useState(defaults.maxHomes)
  const [minHomes, setMinHomes] = useState(defaults.minHomes)
  const [cutoffDate, setCutoffDate] = useState(defaults.cutoffDate)
  /** Only what the owner typed, by the smallest size of each range. Everything else follows the suggestion. */
  const [typed, setTyped] = useState<Record<number, string>>({})
  const errors = state?.errors ?? {}

  // In list order, which is also the order the form sends, so the server adds the minutes up the same way.
  const extra = nearby.filter((a) => extraIds.includes(a.id))
  const chosenIds = useMemo(() => [main.id, ...extraIds], [main.id, extraIds])
  const spots = whole(maxHomes, 2, MAX_HOMES),
    minimum = whole(minHomes, 1, spots)
  const pricing: PricingInput = {
    ...costs,
    minutesPerJob,
    customerShare: share,
    hopMinutes: blockHopMinutes(at(main), extra.map(at)),
  }
  const suggested = priceTable(spots, pricing)
  const boxes = rangeStarts(spots).map((from) => typed[from] ?? dollars(suggested[from - 1]!.priceCents))
  const own = withOwnPrices(
    suggested,
    boxes.map((text) => centsFrom(text) ?? NaN),
  )
  const problem = boxes.some((text) => centsFrom(text) === null)
    ? WHOLE_DOLLARS
    : typeof own === 'string'
      ? own
      : null
  const prices = typeof own === 'string' ? suggested : own

  const mapAreas = useMemo<MapArea[]>(
    () => [main, ...nearby].map((a, i) => ({ ...a, shade: chosenIds.includes(a.id) ? 3 : 1, number: i + 1 })),
    [main, nearby, chosenIds],
  )
  const pins = useMemo(
    () =>
      job
        ? [{ id: job.id, lat: job.lat, lon: job.lon, label: `Your job: ${job.customerName}`, isChosen: true }]
        : [],
    [job],
  )
  const toggle = (id: string) =>
    setExtraIds((now) =>
      now.includes(id)
        ? now.filter((x) => x !== id)
        : id === main.id || now.length >= maxExtra
          ? now
          : [...now, id],
    )
  const shareId = useId()

  /** The counts and drive depend on the day, so the server works them out again. */
  const changeDay = (date: string) => {
    if (date < earliest || date > `${Number(today.slice(0, 4)) + 2}`) return
    setCutoffDate(suggestedCutoff(date, today))
    router.replace(`/business/deals/new?area=${main.id}&date=${date}`, { scroll: false })
  }

  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    // The price message is already on screen. The server checks the same rule again.
    if (problem)
      return e.currentTarget.querySelector<HTMLElement>('[name="price"][aria-invalid="true"]')?.focus()
    const data = new FormData(e.currentTarget)
    startTransition(() => action(data))
  }

  const reach = reachText([main, ...extra])
  return (
    <form
      ref={form}
      noValidate
      className="pb-6"
      // Sent by hand, because React empties a form after its action and the owner's typing must survive an error.
      onSubmit={submit}
    >
      <input type="hidden" name="areaId" value={main.id} />
      {job && (
        <>
          <input type="hidden" name="jobId" value={job.id} />
          <input type="hidden" name="serviceDate" value={serviceDate} />
        </>
      )}
      <h1 className="text-2xl sm:text-3xl">Open a block on {main.label}</h1>
      <p className="mt-2 max-w-[70ch] text-lg">
        {showDate(serviceDate)}.{' '}
        {job ? (
          <>
            <strong>{job.customerName}</strong> is your first home, booked outside BlockSave.
          </>
        ) : (
          `${Math.round(costs.roundTripMinutes)} minutes of driving, there and back${isEstimate ? ' (estimate)' : ''}.`
        )}
      </p>
      {state && (
        <div className="mt-5">
          <Notice tone="error">
            {state.message ?? errors.extraAreaIds?.[0] ?? 'Fix the marked fields, then open the block.'}
          </Notice>
        </div>
      )}

      <section className="mt-7 border-t-2 border-asphalt pt-4">
        <h2 className="text-xl">Who hears about it</h2>
        <div className="mt-3 grid gap-x-8 gap-y-5 lg:grid-cols-2">
          <Neighborhoods
            main={main}
            nearby={nearby}
            extraIds={extraIds}
            onToggle={toggle}
            hasJob={!!job}
            max={maxExtra}
          />
          <StreetMap
            label="Map of neighborhoods for this block"
            areas={mapAreas}
            pins={pins}
            chosenIds={chosenIds}
            onSelect={toggle}
            className="h-72 lg:h-full lg:min-h-80"
          />
        </div>
        <p className="mt-4 text-lg" aria-live="polite">
          <strong>{reach ?? 'Nobody'}</strong> will get an alert.{!reach && ' Plan on flyers.'}
        </p>
        {reach && (
          <p className="mt-1 text-slate">
            People who usually respond, and new sign-ups, hear first. The rest hear a day later if there are
            spots left.
          </p>
        )}
      </section>

      <section className="mt-9 border-t-2 border-asphalt pt-4">
        <h2 className="text-xl">What homes pay</h2>
        <p className="mt-1 text-slate">
          Everyone pays the same price{job ? `, including ${job.customerName}` : ''}. It drops as more homes
          join.
        </p>
        <div className="mt-2">
          <StreetStrip prices={prices} homesJoined={minimum} />
        </div>
        <Prices
          suggested={suggested}
          boxes={boxes}
          typed={typed}
          onType={(from, text) => setTyped((now) => ({ ...now, [from]: text }))}
          onReset={() => setTyped({})}
          problem={problem}
          pricing={pricing}
          minutesPerJob={minutesPerJob}
          minHomes={minimum}
        >
          <label htmlFor={shareId} className="block font-semibold">
            Savings you give to customers: {Math.round(share * 100)}%
          </label>
          <input
            id={shareId}
            name="customerShare"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={share}
            onChange={(e) => setShare(Number(e.target.value))}
            className="mt-1 h-11 w-full cursor-pointer accent-sign"
          />
        </Prices>
      </section>

      <section className="mt-9 border-t-2 border-asphalt pt-4">
        <h2 className="text-xl">When, and how many</h2>
        <div className="mt-4 grid grid-cols-2 gap-5 lg:grid-cols-3">
          {!job && (
            <Field
              label="Work day"
              name="serviceDate"
              type="date"
              min={earliest}
              defaultValue={serviceDate}
              onChange={(e) => changeDay(e.target.value)}
              required
              error={errors.serviceDate?.[0]}
            />
          )}
          <Field
            label="Last day to join"
            name="cutoffDate"
            type="date"
            value={cutoffDate}
            onChange={(e) => setCutoffDate(e.target.value)}
            required
            hint="Closes at 8 PM"
            error={errors.cutoffDate?.[0]}
          />
          <Field
            label="Arrive from"
            name="windowStart"
            type="time"
            defaultValue={defaults.windowStart}
            required
            error={errors.windowStart?.[0]}
          />
          <Field
            label="Arrive until"
            name="windowEnd"
            type="time"
            defaultValue={defaults.windowEnd}
            required
            error={errors.windowEnd?.[0]}
          />
          <Field
            label="Fewest homes"
            name="minHomes"
            type="number"
            inputMode="numeric"
            min={2}
            max={MAX_HOMES}
            value={minHomes || ''}
            onChange={(e) => setMinHomes(e.target.valueAsNumber)}
            required
            hint={job ? `Counts ${job.customerName}` : 'Below this, the day is off'}
            error={errors.minHomes?.[0]}
          />
          <Field
            label="Most homes"
            name="maxHomes"
            type="number"
            inputMode="numeric"
            min={2}
            max={MAX_HOMES}
            value={maxHomes || ''}
            onChange={(e) => setMaxHomes(e.target.valueAsNumber)}
            required
            error={errors.maxHomes?.[0]}
          />
        </div>
        {job && (
          <p className="mt-5 max-w-[70ch]">
            {minimum > 2 ? `If fewer than ${minimum - 1} neighbors join` : 'If nobody joins'}, there is no
            block. {job.customerName}’s job still goes ahead at your usual price,{' '}
            {money(costs.basePriceCents)}.
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">
            {pending ? 'Opening the block' : 'Open the block'}
          </Button>
          <p className="text-slate">Prices are locked once you open the block.</p>
        </div>
      </section>
    </form>
  )
}
