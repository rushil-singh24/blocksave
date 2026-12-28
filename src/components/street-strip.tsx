import type { PriceLevel } from '@/domain/pricing'
import { money, plural } from './format'
import { PricePlate } from './price-plate'

/** Three house shapes on a 40 x 52 grid, all standing on the baseline. */
const HOUSES = [
  { body: 'M4 50V24L20 9l16 15v26Z', windows: ['M10 27h7v7h-7Z', 'M23 27h7v7h-7Z'], door: 'M16.5 50V39h7v11Z' },
  { body: 'M6 50V12h28v38Z', windows: ['M11 18h7v7h-7Z', 'M22 18h7v7h-7Z', 'M22 32h7v7h-7Z'], door: 'M11 50V34h7v16Z' },
  { body: 'M3 50V28L13 18h14l10 10v22Z', windows: ['M9 31h8v7H9Z'], door: 'M23 50V34h7v16Z' },
] as const

export function House({ shape, joined }: { shape: number; joined: boolean }) {
  const house = HOUSES[shape % HOUSES.length]!
  const cutout = `transition-colors duration-[450ms] ${joined ? 'fill-paper' : 'fill-transparent stroke-control'}`
  return (
    <svg viewBox="0 0 40 52" className="block w-full max-w-16 lg:max-w-24" aria-hidden="true">
      <path d={house.body} strokeWidth="2" strokeLinejoin="round"
        className={`transition-colors duration-[450ms] ${joined ? 'fill-sign stroke-sign' : 'fill-paper stroke-control'}`} />
      {house.windows.map((d) => <path key={d} d={d} strokeWidth="1.5" className={cutout} />)}
      <path d={house.door} strokeWidth="1.5" className={cutout} />
    </svg>
  )
}

export interface StreetStripProps {
  prices: PriceLevel[]
  homesJoined: number
  /** Homes that count toward the price. Differs from `homesJoined` after a cancellation. */
  peakHomes?: number
}

/** The price table drawn as a street. */
export function StreetStrip({ prices, homesJoined, peakHomes = homesJoined }: StreetStripProps) {
  const spots = prices.length
  const level = Math.min(Math.max(peakHomes, 1), spots)
  const current = prices[level - 1]
  if (!current) return null
  const next = prices.slice(level).find((p) => p.priceCents < current.priceCents)
  const description =
    `${homesJoined} of ${plural(spots, 'home')} joined. The price is ${money(current.priceCents)}.` +
    (next ? ` It drops to ${money(next.priceCents)} at ${plural(next.homes, 'home')}.` : ' This is the lowest price.')

  return (
    <div role="img" aria-label={description} className="w-full">
      <div className="px-7">
        <div className="relative h-14">
          <div className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center transition-[left] duration-[450ms] ease-out"
            style={{ left: `${((level - 0.5) / spots) * 100}%` }}>
            <PricePlate cents={current.priceCents} />
            <span className="h-4 w-1 bg-asphalt" />
          </div>
        </div>
        <div className="grid items-end" style={{ gridTemplateColumns: `repeat(${spots}, minmax(0, 1fr))` }}>
          {prices.map((p) => (
            <span key={p.homes} className="flex justify-center px-0.5"><House shape={p.homes - 1} joined={p.homes <= homesJoined} /></span>
          ))}
        </div>
      </div>
      <div className="flex h-4 items-center bg-asphalt">
        <div className="h-0.5 w-full bg-[repeating-linear-gradient(90deg,var(--color-paper)_0_18px,transparent_18px_36px)]" />
      </div>
      <div className="grid px-7 pt-2 text-center text-sm tabular-nums" style={{ gridTemplateColumns: `repeat(${spots}, minmax(0, 1fr))` }}>
        {prices.map((p, i) => {
          const drops = i === 0 || p.priceCents < prices[i - 1]!.priceCents
          // Long streets on a phone have room for the first, current and last price only.
          const crowded = spots > 6 && p.homes !== level && !((p.homes === 1 || p.homes === spots) && Math.abs(p.homes - level) > 1)
          return (
            <span key={p.homes} className={`${p.homes === level ? 'font-bold' : 'text-slate'} ${crowded ? 'max-sm:invisible' : ''}`}>
              {drops ? money(p.priceCents) : ''}
            </span>
          )
        })}
      </div>
    </div>
  )
}
