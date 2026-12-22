import { describe, expect, it } from 'vitest'
import { discountPerHomeCents, priceTable, type PricingInput } from './pricing'

const input = (over: Partial<PricingInput> = {}): PricingInput => ({
  basePriceCents: 14000, lowestPriceCents: 1000, crewCostPerHourCents: 6000,
  roundTripMinutes: 30, hopMinutes: 3, customerShare: 0.5, ...over,
})

describe('pricing', () => {
  it.each([
    { roundTripMinutes: 30, hopMinutes: 3, crewCostPerHourCents: 6000, dollars: [0, 6, 9, 10, 10] },
    { roundTripMinutes: 50, hopMinutes: 4, crewCostPerHourCents: 11000, dollars: [0, 21, 28, 31, 33] },
  ])('matches the brief: T=$roundTripMinutes h=$hopMinutes', ({ dollars, ...over }) => {
    expect([1, 2, 3, 4, 5].map((n) => discountPerHomeCents(n, input(over)) / 100)).toEqual(dollars)
  })

  it('never rises as homes join, never passes the lowest price, and stays in whole cents', () => {
    for (const roundTripMinutes of [0, 2, 17.3, 45, 120])
      for (const hopMinutes of [0, 2.7, 6])
        for (const customerShare of [0, 0.33, 0.5, 1])
          for (const lowestPriceCents of [1000, 11050, 14000]) {
            const prices = priceTable(12, input({ roundTripMinutes, hopMinutes, customerShare, lowestPriceCents })).map((p) => p.priceCents)
            prices.forEach((p, i) => {
              expect(Number.isInteger(p)).toBe(true)
              expect(p).toBeGreaterThanOrEqual(lowestPriceCents)
              if (i) expect(p).toBeLessThanOrEqual(prices[i - 1]!)
            })
          }
  })

  it('gives no discount when homes are farther apart than the base is', () => {
    expect(discountPerHomeCents(5, input({ roundTripMinutes: 3, hopMinutes: 8 }))).toBe(0)
  })
})
