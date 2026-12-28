'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { buttonClass } from '@/components/button'
import type { MapArea } from '@/components/street-map'
import type { Point } from '@/domain/geo'
import { SIGNUP_BANDS, type SignupBand } from '@/domain/signups'

const StreetMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false, loading: () => <div className="grid size-full place-items-center bg-curb text-slate">Loading the map</div>,
})

/** Built on the server. Small sign-up counts are already hidden here, so the browser never receives them. */
export interface PlannerArea extends MapArea {
  number: number
  /** 0 for every neighborhood under 5, whatever its real count. */
  signupShade: SignupBand
  signups: string
  advice: string
  canOpen: boolean
  reason: string
  change: string | null
  alertNote: string
  facts: [string, string][]
}

interface Props {
  areas: PlannerArea[]
  shop: Point & { radiusMiles: number }
  week: string
}

const RAMP = ['bg-opportunity-1', 'bg-opportunity-2', 'bg-opportunity-3', 'bg-opportunity-4', 'bg-opportunity-5'] as const
const SHADING = [['earnings', 'Best day'], ['signups', 'Sign-ups']] as const
type Shading = (typeof SHADING)[number][0]

function ShadingSwitch({ value, onChange }: { value: Shading; onChange: (value: Shading) => void }) {
  return (
    <div role="group" aria-label="Shade the map by" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm text-slate" aria-hidden="true">Shade the map by</span>
      <div className="flex">
        {SHADING.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}
            className="-ml-0.5 min-h-11 cursor-pointer border-2 border-sign bg-paper px-4 font-semibold text-sign first:ml-0 first:rounded-l-control last:rounded-r-control focus-visible:z-10 aria-pressed:bg-sign aria-pressed:text-paper">{label}</button>
        ))}
      </div>
    </div>
  )
}

function Legend({ shading }: { shading: Shading }) {
  if (shading === 'earnings') {
    return (
      <div className="flex items-center gap-2">
        <span>Wait</span>
        <span className="flex" aria-hidden="true">{RAMP.map((c) => <span key={c} className={`h-3 w-7 ${c}`} />)}</span>
        <span>Best day</span>
      </div>
    )
  }
  return (
    <div>
      <p>Homes signed up for alerts</p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-7 border-2 border-slate bg-paper" />Fewer than 5</li>
        {SIGNUP_BANDS.map((b, i) => <li key={b.from} className="flex items-center gap-1.5"><span aria-hidden="true" className={`h-3 w-7 ${RAMP[i]}`} />{b.label}</li>)}
      </ul>
    </div>
  )
}

export function Planner({ areas, shop, week }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [shading, setShading] = useState<Shading>('earnings')
  const shaded = useMemo(() => (shading === 'signups' ? areas.map((a) => ({ ...a, shade: a.signupShade })) : areas), [areas, shading])
  const pick = (id: string, scroll = false) => {
    setSelectedId((now) => (now === id ? null : id))
    if (scroll) document.getElementById(`area-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="lg:order-2">
        <div className="lg:sticky lg:top-4">
          <ShadingSwitch value={shading} onChange={setShading} />
          <StreetMap label="Map of neighborhoods in your travel area" areas={shaded} shop={shop} selectedId={selectedId} onSelect={(id) => pick(id, true)} className="h-80 sm:h-[26rem] lg:h-[calc(100dvh-25rem)] lg:min-h-[28rem]" />
          <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-slate">
            <Legend shading={shading} />
            <span>Dashed line: {shop.radiusMiles} miles from your shop</span>
            {selectedId && <button type="button" onClick={() => setSelectedId(null)} className="min-h-11 cursor-pointer font-semibold text-sign underline underline-offset-4">Show whole area</button>}
          </div>
        </div>
      </div>

      <ol className="border-t-2 border-asphalt lg:order-1">
        {areas.map((a) => {
          const isSelected = a.id === selectedId
          return (
            <li key={a.id} id={`area-${a.id}`} className={`scroll-mt-4 border-b border-control ${isSelected ? 'bg-paper' : ''}`}>
              <h2>
                <button type="button" aria-expanded={isSelected} onClick={() => pick(a.id)} className={`grid w-full cursor-pointer grid-cols-[2.25rem_1fr_auto] items-baseline gap-x-2 py-3 text-left hover:bg-paper ${isSelected ? 'px-4' : 'hover:px-4'}`}>
                  <span className="text-xl font-black tabular-nums text-sign">{a.number}</span>
                  <span className="text-lg leading-snug">{a.label}</span>
                  <span className="font-sans text-sm font-semibold tracking-normal">{shading === 'signups' ? a.signups : a.advice}</span>
                </button>
              </h2>
              {(a.change || !isSelected) && <p className={`pb-3 text-sm ${isSelected ? 'px-4' : ''} pl-11 ${a.change ? 'font-semibold text-sign' : 'text-slate'}`}>{a.change ?? a.reason}</p>}
              {isSelected && (
                <div className="px-4 pb-5">
                  <p>{a.reason}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-6 text-sm tabular-nums">
                    {a.facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 border-b border-curb py-1.5"><dt className="text-slate">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}
                  </dl>
                  {a.canOpen && (
                    <>
                      <p className="mt-4">{a.alertNote} You see each name and address when that home joins.</p>
                      <Link href={`/business/deals/new?area=${a.id}&week=${week}`} className={`mt-3 ${buttonClass('main')}`}>Open a block here</Link>
                    </>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
