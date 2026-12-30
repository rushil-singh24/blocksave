import { describe, expect, it } from 'vitest'
import { compareChannels, likelyRange } from './channels'
import type { PriceLevel } from './pricing'
import { blockFigures, lessonFrom } from './results'

const prices: PriceLevel[] = [
  { homes: 1, priceCents: 10000, savedMinutes: 0 },
  { homes: 2, priceCents: 9000, savedMinutes: 40 },
  { homes: 3, priceCents: 8000, savedMinutes: 80 },
]

describe('block figures', () => {
  it('matches the sums done by hand', () => {
    // 3 homes at $80 is $240. Each saved $20 on $100, so $60.
    expect(blockFigures(prices, 3, 3)).toEqual({
      homes: 3,
      priceCents: 8000,
      soloPriceCents: 10000,
      revenueCents: 24000,
      discountCents: 6000,
      savedMinutes: 80,
    })
  })
  it('keeps the price already reached, but counts time only for homes served', () => {
    // 2 homes at the three-home price of $80 is $160, and two homes save 40 minutes.
    expect(blockFigures(prices, 3, 2)).toMatchObject({
      priceCents: 8000,
      revenueCents: 16000,
      discountCents: 4000,
      savedMinutes: 40,
    })
  })
  it('handles one home and none', () => {
    expect(blockFigures(prices, 1, 1)).toMatchObject({
      revenueCents: 10000,
      discountCents: 0,
      savedMinutes: 0,
    })
    expect(blockFigures(prices, 0, 0)).toMatchObject({ revenueCents: 0, discountCents: 0, savedMinutes: 0 })
  })
})

describe('what a block taught us', () => {
  it('compares the neighborhood with and without this block', () => {
    // 4 of 10 before, then 8 of 10 more makes 12 of 20.
    expect(lessonFrom('Elm Street', { alerted: 10, engaged: 4 }, { alerted: 10, engaged: 8 })).toContain(
      'up from 40% to 60%',
    )
    expect(lessonFrom('Elm Street', { alerted: 10, engaged: 4 }, { alerted: 10, engaged: 0 })).toContain(
      'down from 40% to 20%',
    )
    expect(lessonFrom('Elm Street', { alerted: 10, engaged: 4 }, { alerted: 10, engaged: 4 })).toContain(
      'stayed at 40%',
    )
  })
  it('gives no numbers for fewer than 5 alerts, and says when there is nothing to compare', () => {
    expect(lessonFrom('Elm Street', { alerted: 40, engaged: 4 }, { alerted: 4, engaged: 4 })).not.toMatch(
      /\d/,
    )
    expect(lessonFrom('Elm Street', { alerted: 9, engaged: 1 }, { alerted: 11, engaged: 5 })).toMatch(
      /30%.*too few before/,
    )
    expect(lessonFrom('Elm Street', { alerted: 9, engaged: 1 }, { alerted: 0, engaged: 0 })).toContain(
      'read back yet',
    )
  })
})

describe('email against flyers', () => {
  const counts = { alerts: 13, emailJoins: 3, flyers: 100, flyerScans: 7, flyerJoins: 0 }
  it('works out the likely range', () => {
    const [low, high] = likelyRange(3, 13)
    expect([low, high]).toEqual([expect.closeTo(0.082, 3), expect.closeTo(0.503, 3)])
    expect(likelyRange(0, 100)[1]).toBeCloseTo(0.037, 3)
  })
  it('names a winner only when the ranges are apart', () => {
    expect(compareChannels(counts)).toMatchObject({ verdict: 'email', scanRate: 0.07, flyerRate: 0 })
    expect(compareChannels({ ...counts, emailJoins: 0, flyerJoins: 60 }).verdict).toBe('flyers')
    expect(compareChannels({ ...counts, emailJoins: 1, flyerJoins: 2 }).verdict).toBe('unclear')
  })
  it('gives no rate below either threshold or when the flyer count cannot be right', () => {
    expect(compareChannels({ ...counts, alerts: 9 })).toMatchObject({
      verdict: 'not_enough',
      emailRate: null,
    })
    expect(compareChannels({ ...counts, flyers: 49 })).toMatchObject({
      verdict: 'not_enough',
      flyerRate: null,
      scanRate: null,
    })
    expect(compareChannels({ ...counts, flyers: 50, flyerScans: 51 }).scanRate).toBeNull()
  })
})
