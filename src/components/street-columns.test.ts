import { describe, expect, it } from 'vitest'
import { priceTable, withOwnPrices, type PriceLevel } from '@/domain/pricing'
import { rangeLabel } from './format'
import { houseCenter, streetColumns } from './street-columns'

const table = (homes: number) =>
  priceTable(homes, {
    basePriceCents: 18900,
    lowestPriceCents: 9900,
    crewCostPerHourCents: 13000,
    roundTripMinutes: 50,
    hopMinutes: 3,
    customerShare: 0.7,
  })
/** The street is about 318px wide on a 390px phone. */
const PHONE = 318

describe('the street drawing', () => {
  it('gives each range one label', () => {
    expect(streetColumns(table(8)).map(rangeLabel)).toEqual([
      '1 home',
      '2 homes',
      '3 to 4 homes',
      '5 to 7 homes',
      '8 homes',
    ])
    expect(streetColumns(table(12)).at(-1)).toMatchObject({ from: 8, to: 12, homes: [8, 9, 10, 11, 12] })
  })
  it('leaves room for every price on a phone, with 8 or 12 homes and long prices', () => {
    const long = withOwnPrices(table(12), [125000, 120000, 115000, 110000, 105000]) as PriceLevel[]
    for (const [prices, letters] of [
      [table(8), 4],
      [table(12), 4],
      [long, 6],
    ] as const) {
      for (const c of streetColumns(prices)) expect(c.share * PHONE).toBeGreaterThan(letters * 8)
    }
  })
  it('fills the street exactly and keeps the houses in order', () => {
    const columns = streetColumns(table(12))
    expect(columns.reduce((sum, c) => sum + c.share, 0)).toBeCloseTo(1)
    const centers = table(12).map((p) => houseCenter(columns, p.homes))
    centers.forEach((c, i) => expect(c).toBeGreaterThan(i ? centers[i - 1]! : 0))
    expect(centers.at(-1)).toBeLessThan(1)
  })
  it('draws one column when the price never changes', () => {
    const flat = table(4).map((p) => ({ ...p, priceCents: 10000 }))
    expect(streetColumns(flat).map(rangeLabel)).toEqual(['1 to 4 homes'])
    expect(houseCenter(streetColumns(flat), 1)).toBeCloseTo(0.125)
  })
})
