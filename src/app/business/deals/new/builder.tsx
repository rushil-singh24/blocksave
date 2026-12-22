'use client'

import { useActionState, useId, useState } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { money, plural } from '@/components/format'
import { Notice } from '@/components/notice'
import { StreetStrip } from '@/components/street-strip'
import { PRIVACY_FLOOR } from '@/domain/config'
import { priceTable, type PricingInput } from '@/domain/pricing'
import { publishAction } from '../../actions'

interface Props {
  area: { id: string; label: string }
  costs: Omit<PricingInput, 'customerShare'>
  minutesPerJob: number
  isEstimate: boolean
  eligible: number
  defaults: { serviceDate: string; cutoffDate: string; minHomes: number; maxHomes: number; customerShare: number }
}

export function DealBuilder({ area, costs, minutesPerJob, isEstimate, eligible, defaults }: Props) {
  const [state, action, pending] = useActionState(publishAction, null)
  const [share, setShare] = useState(defaults.customerShare)
  const [maxHomes, setMaxHomes] = useState(defaults.maxHomes)
  const [minHomes, setMinHomes] = useState(defaults.minHomes)
  const shareId = useId()
  const spots = Math.min(12, Math.max(2, maxHomes || 2))
  const prices = priceTable(spots, { ...costs, customerShare: share })
  const perMinute = costs.crewCostPerHourCents / 60
  const errors = state?.errors ?? {}
  const people = eligible === 0 ? 'Nobody there can be alerted yet, so plan on flyers.' : eligible < PRIVACY_FLOOR ? 'Fewer than 5 people will get an alert.' : `${plural(eligible, 'person', 'people')} will get an alert.`

  return (
    <form action={action} className="py-6">
      <input type="hidden" name="areaId" value={area.id} />
      <h1 className="text-2xl sm:text-3xl">Open a block on {area.label}</h1>
      <p className="mt-2 text-slate">{Math.round(costs.roundTripMinutes)} minutes of driving, there and back{isEstimate ? ' (estimate)' : ''}. {people}</p>
      {Object.keys(errors).length > 0 && <div className="mt-6"><Notice tone="error">Fix the marked fields, then open the block.</Notice></div>}

      <div className="mt-8"><StreetStrip prices={prices} homesJoined={Math.min(Math.max(minHomes || 1, 1), spots)} /></div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-6">
          <div>
            <label htmlFor={shareId} className="block font-semibold">Savings you give to customers: {Math.round(share * 100)}%</label>
            <input id={shareId} name="customerShare" type="range" min="0" max="1" step="0.05" value={share} onChange={(e) => setShare(Number(e.target.value))} className="mt-2 h-11 w-full accent-sign" />
            <p className="text-sm text-slate">You keep the other {Math.round((1 - share) * 100)}% of what the shorter drive saves.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Work day" name="serviceDate" type="date" defaultValue={defaults.serviceDate} required error={errors.serviceDate?.[0]} />
            <Field label="Last day to join" name="cutoffDate" type="date" defaultValue={defaults.cutoffDate} required hint="Closes at 8 PM" error={errors.cutoffDate?.[0]} />
            <Field label="Arrive from" name="windowStart" type="time" defaultValue="09:00" required error={errors.windowStart?.[0]} />
            <Field label="Arrive until" name="windowEnd" type="time" defaultValue="16:00" required error={errors.windowEnd?.[0]} />
            <Field label="Fewest homes" name="minHomes" type="number" inputMode="numeric" min={2} max={12} value={minHomes || ''} onChange={(e) => setMinHomes(e.target.valueAsNumber)} required hint="Below this, the day is off" error={errors.minHomes?.[0]} />
            <Field label="Most homes" name="maxHomes" type="number" inputMode="numeric" min={2} max={12} value={maxHomes || ''} onChange={(e) => setMaxHomes(e.target.valueAsNumber)} required error={errors.maxHomes?.[0]} />
          </div>
        </div>
        <div>
          <table className="w-full border-t-2 border-asphalt text-right tabular-nums">
            <caption className="pb-2 text-left font-sign text-xl font-extrabold">What the day earns</caption>
            <thead className="text-sm text-slate">
              <tr className="border-b border-control"><th scope="col" className="py-2 text-left font-semibold">Homes</th><th scope="col" className="font-semibold">Price each</th><th scope="col" className="font-semibold">Minutes saved</th><th scope="col" className="font-semibold">After crew time</th></tr>
            </thead>
            <tbody>
              {prices.map((p) => {
                const earns = Math.round(p.homes * (p.priceCents - perMinute * minutesPerJob) - perMinute * (costs.roundTripMinutes + (p.homes - 1) * costs.hopMinutes))
                return (
                  <tr key={p.homes} className={`border-b border-curb ${p.homes < minHomes ? 'text-slate' : 'font-semibold'}`}>
                    <th scope="row" className="py-2 text-left font-[inherit]">{p.homes}{p.homes === minHomes && <span className="font-normal text-slate"> (minimum)</span>}</th>
                    <td>{money(p.priceCents)}</td><td>{Math.round(p.savedMinutes)}</td><td className={earns < 0 ? 'text-stop' : ''}>{money(Math.round(earns / 100) * 100)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-4 text-sm text-slate">Prices are locked once you open the block.</p>
          <Button look="main" type="submit" disabled={pending} className="mt-4 w-full sm:w-auto">{pending ? 'Opening the block' : 'Open the block'}</Button>
        </div>
      </div>
    </form>
  )
}
