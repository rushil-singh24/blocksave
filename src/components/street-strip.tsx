import type { PriceLevel } from '@/domain/pricing'
import { money, plural, rangeLabel } from './format'
import { PricePlate } from './price-plate'
import { columnTemplate, houseCenter, streetColumns } from './street-columns'

/** Three house shapes on a 40 x 52 grid, all standing on the baseline. */
const HOUSES = [
  {
    body: 'M4 50V24L20 9l16 15v26Z',
    windows: ['M10 27h7v7h-7Z', 'M23 27h7v7h-7Z'],
    door: 'M16.5 50V39h7v11Z',
  },
  {
    body: 'M6 50V12h28v38Z',
    windows: ['M11 18h7v7h-7Z', 'M22 18h7v7h-7Z', 'M22 32h7v7h-7Z'],
    door: 'M11 50V34h7v16Z',
  },
  { body: 'M3 50V28L13 18h14l10 10v22Z', windows: ['M9 31h8v7H9Z'], door: 'M23 50V34h7v16Z' },
] as const

export function House({ shape, joined }: { shape: number; joined: boolean }) {
  const house = HOUSES[shape % HOUSES.length]!
  const cutout = `transition-colors duration-[450ms] ${joined ? 'fill-paper' : 'fill-transparent stroke-control'}`
  return (
    <svg viewBox="0 0 40 52" className="block w-full max-w-16 lg:max-w-24" aria-hidden="true">
      <path
        d={house.body}
        strokeWidth="2"
        strokeLinejoin="round"
        className={`transition-colors duration-[450ms] ${joined ? 'fill-sign stroke-sign' : 'fill-paper stroke-control'}`}
      />
      {house.windows.map((d) => (
        <path key={d} d={d} strokeWidth="1.5" className={cutout} />
      ))}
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

/** The price table drawn as a street. Houses that share a price stand together, over one label. */
export function StreetStrip({ prices, homesJoined, peakHomes = homesJoined }: StreetStripProps) {
  const spots = prices.length
  const level = Math.min(Math.max(peakHomes, 1), spots)
  const current = prices[level - 1]
  if (!current) return null
  const columns = streetColumns(prices)
  const grid = { gridTemplateColumns: columnTemplate(columns) }
  const description =
    `${homesJoined} of ${plural(spots, 'home')} booked. The price is ${money(current.priceCents)}. ` +
    `Price for each home: ${columns.map((c) => `${rangeLabel(c)}, ${money(c.priceCents)}`).join('; ')}.`

  return (
    <div role="img" aria-label={description} className="@container w-full">
      <div className="px-4 @xl:px-7">
        <div className="relative h-14">
          <div
            className="absolute bottom-0 flex -translate-x-1/2 flex-col items-center transition-[left] duration-[450ms] ease-out"
            style={{ left: `${houseCenter(columns, level) * 100}%` }}
          >
            <PricePlate cents={current.priceCents} />
            <span className="h-4 w-1 bg-asphalt" />
          </div>
        </div>
        <div className="grid items-end" style={grid}>
          {columns.map((c) => (
            <span key={c.from} className="flex items-end">
              {c.homes.map((home) => (
                <span key={home} className="flex min-w-0 flex-1 justify-center">
                  {/* One width for every house, however wide its range is. */}
                  <span
                    className="flex justify-center"
                    style={{ width: `min(100%, ${(80 / spots).toFixed(2)}cqw)` }}
                  >
                    <House shape={home - 1} joined={home <= homesJoined} />
                  </span>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>
      <div className="flex h-4 items-center bg-asphalt">
        <div className="h-0.5 w-full bg-[repeating-linear-gradient(90deg,var(--color-paper)_0_18px,transparent_18px_36px)]" />
      </div>
      <div className="grid px-4 pt-2 text-center text-sm tabular-nums @xl:px-7" style={grid}>
        {columns.map((c) => {
          const isCurrent = level >= c.from && level <= c.to
          return (
            <span
              key={c.from}
              className={`mx-0.5 border-t-4 pt-1 whitespace-nowrap ${isCurrent ? 'border-asphalt font-bold' : 'border-curb text-slate'}`}
            >
              <span className="block">
                {c.from === c.to ? c.from : `${c.from} to ${c.to}`}
                <span className="hidden @xl:inline"> {c.to === 1 ? 'home' : 'homes'}</span>
              </span>
              <span className="block font-sign text-base leading-tight font-bold tracking-tight text-asphalt @xl:text-lg @xl:tracking-normal">
                {money(c.priceCents)}
              </span>
            </span>
          )
        })}
      </div>
      <p className="mt-1 text-center text-sm text-slate @xl:hidden">
        Homes on the block, and what each home pays
      </p>
    </div>
  )
}
