import { priceRanges, type PriceLevel, type PriceRange } from '@/domain/pricing'
import { money } from './format'

export interface StreetColumn extends PriceRange {
  /** Share of the street, as a grid `fr` and as a fraction from 0 to 1. */
  weight: number
  share: number
  homes: number[]
}

/** One column per price range. A range of one house is widened when needed, so its price still fits on a phone. */
export function streetColumns(prices: PriceLevel[]): StreetColumn[] {
  const ranges = priceRanges(prices)
  const longest = Math.max(4, ...ranges.map((r) => money(r.priceCents).length))
  const least = prices.length * 0.04 * longest
  const weights = ranges.map((r) => Math.max(r.to - r.from + 1, least))
  const total = weights.reduce((sum, w) => sum + w, 0)
  return ranges.map((r, i) => ({
    ...r,
    weight: weights[i]!,
    share: weights[i]! / total,
    homes: Array.from({ length: r.to - r.from + 1 }, (_, k) => r.from + k),
  }))
}

export const columnTemplate = (columns: StreetColumn[]) =>
  columns.map((c) => `minmax(0, ${c.weight.toFixed(3)}fr)`).join(' ')

/** Where the middle of a house stands, from 0 to 1 along the street. */
export function houseCenter(columns: StreetColumn[], home: number): number {
  let start = 0
  for (const c of columns) {
    if (home <= c.to) return start + (c.share * (home - c.from + 0.5)) / c.homes.length
    start += c.share
  }
  return 1
}
