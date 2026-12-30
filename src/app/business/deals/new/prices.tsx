import type { ReactNode } from 'react'
import { inputClass } from '@/components/field'
import { money, rangeLabel } from '@/components/format'
import { centsFrom } from '@/domain/money'
import { discountPerHomeCents, rangeStarts, type PriceLevel, type PricingInput } from '@/domain/pricing'
import { earningsCents } from '@/domain/ranking'

const wholeDollars = (cents: number) => money(Math.round(cents / 100) * 100)
export const dollars = (cents: number) => String(cents / 100)

/** The working for one size, with the owner's own numbers. */
function HowSuggested({ level, pricing }: { level: PriceLevel; pricing: PricingInput }) {
  const perMinute = pricing.crewCostPerHourCents / 60
  const atLowest = level.priceCents === pricing.lowestPriceCents
  return (
    <p className="text-sm">
      <strong>How we suggest a price:</strong> one trip for {level.homes} homes saves{' '}
      {Math.round(level.savedMinutes)} crew minutes of driving and setup. At {money(Math.round(perMinute))} a
      minute that is {wholeDollars(level.savedMinutes * perMinute)}. Giving customers{' '}
      {Math.round(pricing.customerShare * 100)}% and splitting it {level.homes} ways{' '}
      {atLowest
        ? `would go below your lowest price, so we stop at ${money(level.priceCents)}.`
        : `takes ${money(discountPerHomeCents(level.homes, pricing))} off each home, so ${money(pricing.basePriceCents - discountPerHomeCents(level.homes, pricing))}.`}{' '}
      We never suggest a price where one more home would earn you less.
    </p>
  )
}

interface Props {
  suggested: PriceLevel[]
  /** The text in each box, one per range. */
  boxes: string[]
  typed: Record<number, string>
  onType: (from: number, text: string) => void
  onReset: () => void
  problem: string | null
  pricing: PricingInput
  minutesPerJob: number
  minHomes: number
  children: ReactNode
}

export function Prices({
  suggested,
  boxes,
  typed,
  onType,
  onReset,
  problem,
  pricing,
  minutesPerJob,
  minHomes,
  children,
}: Props) {
  const starts = rangeStarts(suggested.length)
  const cents = boxes.map(centsFrom)
  const earns = (homes: number, price: number) =>
    earningsCents(homes, price, pricing, { ...pricing, minutesPerJob })
  return (
    <div className="mt-6 grid gap-x-10 gap-y-6 lg:grid-cols-[1.4fr_1fr]">
      <div>
        <table className="w-full text-right tabular-nums">
          <thead className="text-sm text-slate">
            <tr className="border-b border-control">
              <th scope="col" className="py-2 text-left font-semibold">
                Block size
              </th>
              <th scope="col" className="font-semibold max-sm:hidden">
                Suggested
              </th>
              <th scope="col" className="font-semibold">
                Your price
              </th>
              <th scope="col" className="font-semibold">
                Day earns, after crew time
              </th>
            </tr>
          </thead>
          <tbody>
            {starts.map((from, i) => {
              const to = (starts[i + 1] ?? suggested.length + 1) - 1
              const range = rangeLabel({ from, to })
              const price = cents[i] ?? null
              const isRise = price !== null && i > 0 && cents[i - 1] != null && price > cents[i - 1]!
              const low = price === null ? null : earns(from, price),
                high = price === null ? null : earns(to, price)
              return (
                <tr key={from} className="border-b border-curb">
                  <th scope="row" className="py-1.5 text-left font-semibold whitespace-nowrap">
                    {range}
                    {minHomes >= from && minHomes <= to && (
                      <span className="text-sm font-normal text-slate max-sm:block">
                        {' '}
                        {from === to ? '(minimum)' : `(minimum ${minHomes})`}
                      </span>
                    )}
                  </th>
                  <td className="max-sm:hidden">{money(suggested[from - 1]!.priceCents)}</td>
                  <td className="py-1.5 pl-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true">$</span>
                      <input
                        name="price"
                        inputMode="numeric"
                        autoComplete="off"
                        value={boxes[i]}
                        onChange={(e) => onType(from, e.target.value)}
                        aria-label={`Price in dollars for ${range}`}
                        aria-invalid={price === null || isRise ? true : undefined}
                        aria-describedby={problem ? 'price-problem' : undefined}
                        className={`${inputClass} w-24! text-right ${typed[from] === undefined ? '' : 'font-bold'}`}
                      />
                    </span>
                    {typed[from] !== undefined && (
                      <span className="block text-sm whitespace-nowrap text-slate sm:hidden">
                        Suggested {money(suggested[from - 1]!.priceCents)}
                      </span>
                    )}
                  </td>
                  <td className="pl-3">
                    {low === null || high === null ? (
                      ''
                    ) : (
                      <span className={low < 0 ? 'text-stop' : ''}>
                        {wholeDollars(low)}
                        {to > from && ` to ${wholeDollars(high)}`}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {problem && (
          <p id="price-problem" role="alert" className="mt-2 font-semibold text-stop">
            {problem}
          </p>
        )}
        {Object.keys(typed).length > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="mt-1 min-h-11 cursor-pointer font-semibold text-sign underline underline-offset-4"
          >
            Use suggested prices
          </button>
        )}
      </div>
      <div className="space-y-3">
        <div>{children}</div>
        <HowSuggested level={suggested[Math.min(3, suggested.length) - 1]!} pricing={pricing} />
        {Object.keys(typed).length > 0 && (
          <p className="text-sm">Prices you typed stay as they are when suggestions change.</p>
        )}
      </div>
    </div>
  )
}
