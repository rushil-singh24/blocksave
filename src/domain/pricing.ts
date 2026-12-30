/** All money is in whole cents. All times are in minutes. */
export interface PricingInput {
  basePriceCents: number
  lowestPriceCents: number
  crewCostPerHourCents: number
  /** Round trip from the business to the area. */
  roundTripMinutes: number
  /** Average drive between neighboring homes in the area. */
  hopMinutes: number
  /** Work saved on each extra home when jobs are close together, such as unloading once. */
  setupMinutesSaved?: number
  /** Work time at one home. With it, a bigger block never earns the business less than a smaller one. */
  minutesPerJob?: number
  /** Share of the savings given to customers, from 0 to 1. */
  customerShare: number
}

export interface PriceLevel {
  homes: number
  priceCents: number
  savedMinutes: number
}

/** Prices change when a block reaches these sizes, so a price covers a range such as 3 to 4 homes. */
export const RANGE_STARTS = [1, 2, 3, 5, 8] as const

/** Crew time avoided by serving `homes` in one trip instead of one trip each: driving, and setting up once. */
export function savedMinutes(
  homes: number,
  input: Pick<PricingInput, 'roundTripMinutes' | 'hopMinutes' | 'setupMinutesSaved'>,
): number {
  return (
    Math.max(0, homes - 1) *
    (Math.max(0, input.roundTripMinutes - input.hopMinutes) + (input.setupMinutesSaved ?? 0))
  )
}

/** Discount for each home, rounded down to a whole dollar. */
export function discountPerHomeCents(homes: number, input: PricingInput): number {
  if (homes < 1) return 0
  const sharedCents = (input.customerShare * input.crewCostPerHourCents * savedMinutes(homes, input)) / 60
  // The epsilon stops an exact dollar such as 9.999999999 from losing a dollar.
  return Math.floor(sharedCents / homes / 100 + 1e-9) * 100
}

/** Every home in a range gets the discount its smallest size has earned, so the price never gives away more than was saved. */
export function priceCents(homes: number, input: PricingInput): number {
  let price = Math.max(input.lowestPriceCents, input.basePriceCents)
  for (const size of RANGE_STARTS) {
    if (size > Math.max(1, homes)) break
    const discounted = Math.max(
      input.lowestPriceCents,
      input.basePriceCents - discountPerHomeCents(size, input),
    )
    // Never above the price of the range before, because homeowners are promised it only drops.
    price = Math.min(price, Math.max(discounted, size > 1 ? worthwhileCents(size, price, input) : 0))
  }
  return price
}

/** The lowest whole-dollar price at which `homes` earn at least as much as one home fewer did at `previousCents`. */
function worthwhileCents(homes: number, previousCents: number, input: PricingInput): number {
  if (input.minutesPerJob === undefined) return 0
  const oneMoreHome =
    (input.crewCostPerHourCents / 60) *
    (input.minutesPerJob + input.hopMinutes - (input.setupMinutesSaved ?? 0))
  return Math.ceil(((homes - 1) * previousCents + oneMoreHome) / homes / 100 - 1e-9) * 100
}

/** The full table, from 1 home to `maxHomes`. Frozen when a deal is published. */
export function priceTable(maxHomes: number, input: PricingInput): PriceLevel[] {
  return Array.from({ length: maxHomes }, (_, i) => ({
    homes: i + 1,
    priceCents: priceCents(i + 1, input),
    savedMinutes: savedMinutes(i + 1, input),
  }))
}

export interface PriceRange {
  from: number
  to: number
  priceCents: number
}

/** Neighboring sizes with the same price, for showing "3 to 4 homes". */
export function priceRanges(prices: PriceLevel[]): PriceRange[] {
  const ranges: PriceRange[] = []
  for (const { homes, priceCents } of prices) {
    const last = ranges.at(-1)
    if (last?.priceCents === priceCents) last.to = homes
    else ranges.push({ from: homes, to: homes, priceCents })
  }
  return ranges
}

export const rangeStarts = (maxHomes: number) => RANGE_STARTS.filter((start) => start <= maxHomes)

/** Replaces suggested prices with the owner's own, one per range start. Returns a message when they break a promise we make to homeowners. */
export function withOwnPrices(suggested: PriceLevel[], ownCents: number[]): PriceLevel[] | string {
  const starts = rangeStarts(suggested.length)
  if (ownCents.length !== starts.length || ownCents.some((c) => !Number.isInteger(c) || c < 100))
    return 'Enter a price of at least $1 for every range.'
  if (ownCents.some((c, i) => i > 0 && c > ownCents[i - 1]!)) return 'Prices cannot go up as more homes join.'
  return suggested.map((p) => ({
    ...p,
    priceCents: ownCents[starts.findLastIndex((start) => start <= p.homes)]!,
  }))
}
