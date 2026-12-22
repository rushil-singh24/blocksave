'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useState } from 'react'
import { buttonClass } from '@/components/button'
import type { MapArea } from '@/components/street-map'
import type { Point } from '@/domain/geo'

const StreetMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false, loading: () => <div className="grid size-full place-items-center bg-curb text-slate">Loading the map</div>,
})

/** Built on the server. Small sign-up counts are already hidden here, so the browser never receives them. */
export interface PlannerArea extends MapArea {
  number: number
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

export function Planner({ areas, shop, week }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const pick = (id: string, scroll = false) => {
    setSelectedId((now) => (now === id ? null : id))
    if (scroll) document.getElementById(`area-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  return (
    <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="lg:order-2">
        <div className="lg:sticky lg:top-4">
          <StreetMap label="Map of neighborhoods in your travel area" areas={areas} shop={shop} selectedId={selectedId} onSelect={(id) => pick(id, true)} className="h-80 sm:h-[26rem] lg:h-[calc(100dvh-22rem)] lg:min-h-[28rem]" />
          <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-slate">
            <div className="flex items-center gap-2">
              <span>Wait</span>
              <span className="flex" aria-hidden="true">{['bg-opportunity-1', 'bg-opportunity-2', 'bg-opportunity-3', 'bg-opportunity-4', 'bg-opportunity-5'].map((c) => <span key={c} className={`h-3 w-7 ${c}`} />)}</span>
              <span>Best day</span>
            </div>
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
                  <span className="font-sans text-sm font-semibold tracking-normal">{a.advice}</span>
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
