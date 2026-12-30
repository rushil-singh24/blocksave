import { priceRanges, type PriceLevel, type PriceRange } from './pricing'

/** How a block looks to one homeowner. */
export interface OfferInput {
  prices: PriceLevel[]
  /** Homes booked now, including a customer the business booked itself. */
  homes: number
  /** The most homes ever booked. A price that was reached stays. */
  peakHomes: number
  /** This person's home is one of them. */
  isIn: boolean
}

export interface OfferRow extends PriceRange {
  isNow: boolean
  note: string
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function describeOffer({ prices, homes, peakHomes, isIn }: OfferInput) {
  const at = (n: number) => Math.min(Math.max(n, 1), prices.length)
  const now = at(peakHomes)
  const canJoin = !isIn && homes < prices.length
  const afterJoin = canJoin ? at(Math.max(peakHomes, homes + 1)) : now
  const rows: OfferRow[] = priceRanges(prices).map((range) => {
    const has = (n: number) => n >= range.from && n <= range.to
    const more = range.from - homes - (canJoin ? 1 : 0)
    const note = has(now)
      ? canJoin && has(afterJoin)
        ? 'Price now, and if you join'
        : 'Price now'
      : range.to < now
        ? 'Already passed'
        : has(afterJoin)
          ? 'If you join'
          : canJoin
            ? `If you and ${count(more, 'more home')} join`
            : `If ${count(more, 'more home')} ${more === 1 ? 'joins' : 'join'}`
    return { ...range, isNow: has(now), note }
  })
  return { nowCents: prices[now - 1]!.priceCents, joinCents: prices[afterJoin - 1]!.priceCents, rows }
}

/**
 * What it takes for the block to happen. With a customer the business booked itself, the crew is in the
 * neighborhood anyway, so what counts is how many neighbors join.
 */
export function minimumWords(minHomes: number, hasCustomer: boolean): string {
  if (!hasCustomer) return `The crew comes if at least ${minHomes} homes join.`
  const neighbors = Math.max(1, minHomes - 1)
  return `The block goes ahead if at least ${neighbors === 1 ? '1 neighbor joins' : `${neighbors} neighbors join`}.`
}
