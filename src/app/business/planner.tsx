'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { buttonClass } from '@/components/button'
import type { MapArea, MapPin } from '@/components/street-map'
import type { Point } from '@/domain/geo'
import { SIGNUP_BANDS, type SignupBand } from '@/domain/signups'

const StreetMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false,
  loading: () => <div className="grid size-full place-items-center bg-curb text-slate">Loading the map</div>,
})

/** Built on the server. Small sign-up counts are already hidden here, so the browser never receives them. */
export interface PlannerArea extends MapArea {
  number: number
  milesAway: number
  /** 0 for every neighborhood under 5, whatever its real count. */
  signupShade: SignupBand
  signups: string
  advice: string
  canOpen: boolean
  summary: string
  reason: string
  change: string | null
  alertNote: string
  /** How this place in the list was worked out. */
  steps: [string, string][]
}

interface Props {
  /** The calendar and the chosen day. */
  children: ReactNode
  areas: PlannerArea[]
  jobs: MapPin[]
  shop: Point & { radiusMiles: number }
  date: string
  dateLabel: string
  /** What was chosen on the calendar. A new key moves the map to its neighborhood. */
  focus: { key: string; areaId: string | null }
  chosenJob: { id: string; areaId: string } | null
}

const RAMP = [
  'bg-opportunity-1',
  'bg-opportunity-2',
  'bg-opportunity-3',
  'bg-opportunity-4',
  'bg-opportunity-5',
] as const
const SHADING = [
  ['earnings', 'Best day'],
  ['signups', 'Sign-ups'],
] as const
type Shading = (typeof SHADING)[number][0]

function ShadingSwitch({ value, onChange }: { value: Shading; onChange: (value: Shading) => void }) {
  return (
    <div role="group" aria-label="Shade the map by" className="flex">
      {SHADING.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          onClick={() => onChange(key)}
          className="-ml-0.5 min-h-11 cursor-pointer border-2 border-sign bg-paper px-3 font-semibold text-sign first:ml-0 first:rounded-l-control last:rounded-r-control focus-visible:z-10 aria-pressed:bg-sign aria-pressed:text-paper"
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Legend({ shading }: { shading: Shading }) {
  if (shading === 'earnings') {
    return (
      <div className="flex items-center gap-2">
        <span>Wait</span>
        <span className="flex" aria-hidden="true">
          {RAMP.map((c) => (
            <span key={c} className={`h-3 w-6 ${c}`} />
          ))}
        </span>
        <span>Best day</span>
      </div>
    )
  }
  return (
    <ul aria-label="Homes signed up for alerts" className="flex flex-wrap gap-x-4 gap-y-1">
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className="h-3 w-6 border-2 border-slate bg-paper" />
        Fewer than 5
      </li>
      {SIGNUP_BANDS.map((b, i) => (
        <li key={b.from} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-3 w-6 ${RAMP[i]}`} />
          {b.label}
        </li>
      ))}
    </ul>
  )
}

function AreaDetails({
  area,
  date,
  chosenJob,
}: {
  area: PlannerArea
  date: string
  chosenJob: Props['chosenJob']
}) {
  const isJobHere = chosenJob?.areaId === area.id
  return (
    <div className="pr-4 pb-4 pl-11">
      <p>{area.reason}</p>
      {area.canOpen && <p className="mt-2">{area.alertNote}</p>}
      <details className="mt-1">
        <summary className="w-fit cursor-pointer py-2.5 font-semibold text-sign underline underline-offset-4">
          How is this ranked?
        </summary>
        <dl className="border-t border-curb text-sm">
          {area.steps.map(([label, text]) => (
            <div key={label} className="gap-x-4 border-b border-curb py-2 sm:grid sm:grid-cols-[9.5rem_1fr]">
              <dt className="font-semibold">{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </details>
      {/* With a job chosen, the amber button belongs to that job. */}
      {isJobHere ? (
        <Link href={`/business/deals/new?job=${chosenJob.id}`} className={`mt-2 ${buttonClass()}`}>
          Open a block around your job
        </Link>
      ) : (
        area.canOpen && (
          <Link
            href={`/business/deals/new?area=${area.id}&date=${date}`}
            className={`mt-2 ${buttonClass(chosenJob ? 'plain' : 'main')}`}
          >
            Open a block here
          </Link>
        )
      )}
    </div>
  )
}

export function Planner({ children, areas, jobs, shop, date, dateLabel, focus, chosenJob }: Props) {
  const [selectedId, setSelectedId] = useState(focus.areaId)
  const [seenFocus, setSeenFocus] = useState(focus.key)
  const [shading, setShading] = useState<Shading>('earnings')
  const [miles, setMiles] = useState(shop.radiusMiles)
  const milesId = useId()
  if (seenFocus !== focus.key) {
    setSeenFocus(focus.key)
    setSelectedId(focus.areaId)
  }

  const inReach = useMemo(() => areas.filter((a) => a.milesAway <= miles), [areas, miles])
  const shaded = useMemo(
    () => (shading === 'signups' ? inReach.map((a) => ({ ...a, shade: a.signupShade })) : inReach),
    [inReach, shading],
  )
  const reach = useMemo(() => ({ ...shop, radiusMiles: miles }), [shop, miles])
  const pick = (id: string, scroll = false) => {
    setSelectedId((now) => (now === id ? null : id))
    if (scroll)
      document.getElementById(`area-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <div className="grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,6fr)] lg:grid-rows-[auto_1fr]">
      <div>{children}</div>

      <section aria-label="Neighborhood map" className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-4">
          <label htmlFor={milesId} className="flex min-h-11 flex-wrap items-center gap-x-4">
            <span>
              Show neighborhoods within{' '}
              <strong className="tabular-nums">
                {miles} {miles === 1 ? 'mile' : 'miles'}
              </strong>
            </span>
            {/* Zooms back out, because the circle is the thing being changed. */}
            <input
              id={milesId}
              type="range"
              min={1}
              max={shop.radiusMiles}
              step={1}
              value={miles}
              aria-valuetext={`${miles} miles from your shop`}
              onChange={(e) => {
                setMiles(e.target.valueAsNumber)
                setSelectedId(null)
              }}
              className="h-11 min-w-32 flex-1 cursor-pointer accent-sign"
            />
          </label>
          {miles === shop.radiusMiles && (
            <p className="text-sm text-slate">
              This is your full travel radius.{' '}
              <Link
                href="/business/settings"
                className="font-semibold text-sign underline underline-offset-4"
              >
                Change it in shop settings
              </Link>
            </p>
          )}
          <div className="relative mt-2">
            <StreetMap
              label="Map of neighborhoods in your travel area"
              areas={shaded}
              pins={jobs}
              shop={reach}
              selectedId={selectedId}
              onSelect={(id) => pick(id, true)}
              className="h-80 sm:h-[26rem] lg:h-[calc(100dvh-22rem)] lg:max-h-[34rem] lg:min-h-[26rem]"
            />
            {selectedId && (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="absolute top-2 left-2 min-h-11 cursor-pointer rounded-control border-2 border-sign bg-paper px-3 font-semibold text-sign"
              >
                Show whole area
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate">
            <ShadingSwitch value={shading} onChange={setShading} />
            <Legend shading={shading} />
          </div>
        </div>
      </section>

      <section aria-labelledby="next" className="lg:col-start-1 lg:row-start-2">
        <h2 id="next" className="text-xl">
          Where to go next
        </h2>
        <p className="mt-1 mb-3 text-sm text-slate" aria-live="polite">
          Best first for {dateLabel}.
          {inReach.length < areas.length && ` Showing ${inReach.length} of ${areas.length}.`}
        </p>
        <ol className="border-t-2 border-asphalt">
          {inReach.length === 0 && (
            <li className="py-4">No neighborhoods that close. Move the slider to look farther out.</li>
          )}
          {inReach.map((a) => {
            const isSelected = a.id === selectedId
            return (
              <li
                key={a.id}
                id={`area-${a.id}`}
                className={`scroll-my-16 border-b border-curb ${isSelected ? 'bg-paper' : ''}`}
              >
                <h3>
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => pick(a.id)}
                    className="grid w-full cursor-pointer grid-cols-[2.25rem_1fr_auto] items-baseline gap-x-2 py-2 pr-4 text-left hover:bg-paper"
                  >
                    <span className="text-right text-xl font-black tabular-nums text-sign">{a.number}</span>
                    <span className="text-lg leading-snug">
                      {a.label}
                      {(a.change || !isSelected) && (
                        <span
                          className={`block font-sans text-sm tracking-normal ${a.change ? 'font-semibold text-sign' : 'font-normal text-slate'}`}
                        >
                          {a.change ?? a.summary}
                        </span>
                      )}
                    </span>
                    <span className="font-sans text-sm font-semibold tracking-normal">
                      {shading === 'signups' ? a.signups : a.advice}
                    </span>
                  </button>
                </h3>
                {isSelected && <AreaDetails area={a} date={date} chosenJob={chosenJob} />}
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
