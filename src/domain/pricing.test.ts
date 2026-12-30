import { describe, expect, it } from 'vitest'
import {
  discountPerHomeCents,
  priceRanges,
  priceTable,
  savedMinutes,
  withOwnPrices,
  type PricingInput,
} from './pricing'

const input = (over: Partial<PricingInput> = {}): PricingInput => ({
  basePriceCents: 14000,
  lowestPriceCents: 1000,
  crewCostPerHourCents: 6000,
  roundTripMinutes: 30,
  hopMinutes: 3,
  customerShare: 0.5,
  ...over,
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
            const prices = priceTable(
              12,
              input({ roundTripMinutes, hopMinutes, customerShare, lowestPriceCents }),
            ).map((p) => p.priceCents)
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

  it('holds one price across each range, and never gives away more than was saved', () => {
    const shop = input({
      basePriceCents: 18900,
      lowestPriceCents: 10900,
      crewCostPerHourCents: 13000,
      roundTripMinutes: 54,
      customerShare: 0.7,
    })
    const table = priceTable(8, shop)
    expect(priceRanges(table).map((r) => [r.from, r.to])).toEqual([
      [1, 1],
      [2, 2],
      [3, 4],
      [5, 7],
      [8, 8],
    ])
    for (const p of table) {
      const saved = (savedMinutes(p.homes, shop) * shop.crewCostPerHourCents) / 60
      expect(p.homes * (shop.basePriceCents - p.priceCents)).toBeLessThanOrEqual(
        saved * shop.customerShare + 1e-6,
      )
    }
  })

  it('never suggests a price where one more home earns the business less', () => {
    for (const minutesPerJob of [15, 40, 90])
      for (const roundTripMinutes of [16, 54, 90])
        for (const customerShare of [0.4, 0.7, 1]) {
          const shop = input({
            basePriceCents: 18900,
            lowestPriceCents: 5000,
            crewCostPerHourCents: 13000,
            roundTripMinutes,
            customerShare,
            minutesPerJob,
            setupMinutesSaved: 5,
          })
          const cost = (13000 / 60) * (minutesPerJob + shop.hopMinutes - 5)
          const prices = priceTable(12, shop).map((p) => p.priceCents)
          prices.forEach((p, i) => {
            if (i === 0) return
            expect(p).toBeLessThanOrEqual(prices[i - 1]!)
            // When a home costs more than it pays, no allowed price can help, so the price stays level.
            const gain = (i + 1) * p - i * prices[i - 1]! - cost
            expect(gain >= -1e-6 || p === prices[i - 1]).toBe(true)
          })
        }
  })

  it('counts setup saved on every home after the first', () => {
    expect(savedMinutes(4, input({ setupMinutesSaved: 5 }))).toBe(3 * 27 + 3 * 5)
    expect(savedMinutes(1, input({ setupMinutesSaved: 5 }))).toBe(0)
  })

  it('takes the owner’s prices, one per range, and refuses ones that rise', () => {
    const table = priceTable(6, input())
    expect(priceRanges(withOwnPrices(table, [14000, 12000, 11000, 9900]) as typeof table)).toEqual([
      { from: 1, to: 1, priceCents: 14000 },
      { from: 2, to: 2, priceCents: 12000 },
      { from: 3, to: 4, priceCents: 11000 },
      { from: 5, to: 6, priceCents: 9900 },
    ])
    expect(withOwnPrices(table, [14000, 12000, 12500, 9900])).toMatch(/cannot go up/)
    expect(withOwnPrices(table, [14000, 12000])).toMatch(/every range/)
    expect(withOwnPrices(table, [14000, 12000, 11000, 0])).toMatch(/every range/)
  })
})
