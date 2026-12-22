/** All money is in whole cents. All times are in minutes. */
export interface PricingInput {
  basePriceCents: number
  lowestPriceCents: number
  crewCostPerHourCents: number
  /** Round trip from the business to the area. */
  roundTripMinutes: number
  /** Average drive between neighboring homes in the area. */
  hopMinutes: number
  /** Share of the savings given to customers, from 0 to 1. */
  customerShare: number
}

export interface PriceLevel {
  homes: number
  priceCents: number
  savedMinutes: number
}

/** Driving avoided by serving `homes` in one trip instead of one trip each. */
export function savedMinutes(homes: number, input: Pick<PricingInput, 'roundTripMinutes' | 'hopMinutes'>): number {
  return Math.max(0, homes - 1) * Math.max(0, input.roundTripMinutes - input.hopMinutes)
}

/** Discount for each home, rounded down to a whole dollar. */
export function discountPerHomeCents(homes: number, input: PricingInput): number {
  if (homes < 1) return 0
  const sharedCents = (input.customerShare * input.crewCostPerHourCents * savedMinutes(homes, input)) / 60
  // The epsilon stops an exact dollar such as 9.999999999 from losing a dollar.
  return Math.floor(sharedCents / homes / 100 + 1e-9) * 100
}

export function priceCents(homes: number, input: PricingInput): number {
  return Math.max(input.lowestPriceCents, input.basePriceCents - discountPerHomeCents(homes, input))
}

/** The full table, from 1 home to `maxHomes`. Frozen when a deal is published. */
export function priceTable(maxHomes: number, input: PricingInput): PriceLevel[] {
  return Array.from({ length: maxHomes }, (_, i) => ({
    homes: i + 1,
    priceCents: priceCents(i + 1, input),
    savedMinutes: savedMinutes(i + 1, input),
  }))
}
