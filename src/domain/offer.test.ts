import { describe, expect, it } from 'vitest'
import { describeOffer, minimumWords } from './offer'
import type { PriceLevel } from './pricing'

const prices: PriceLevel[] = [189, 165, 150, 150, 138, 138, 138, 130].map((dollars, i) => ({
  homes: i + 1,
  priceCents: dollars * 100,
  savedMinutes: i * 50,
}))
const offer = (homes: number, isIn = false, peakHomes = homes) =>
  describeOffer({ prices, homes, peakHomes, isIn })
const notes = (o: ReturnType<typeof offer>) => o.rows.map((r) => r.note)

describe('a block as one homeowner sees it', () => {
  it('starts at the full price when nobody is booked', () => {
    expect(offer(0)).toMatchObject({ nowCents: 18900, joinCents: 18900 })
    expect(notes(offer(0))).toEqual([
      'Price now, and if you join',
      'If you and 1 more home join',
      'If you and 2 more homes join',
      'If you and 4 more homes join',
      'If you and 7 more homes join',
    ])
  })
  it('shows the first neighbor a lower price when the business already has a customer', () => {
    expect(offer(1)).toMatchObject({ nowCents: 18900, joinCents: 16500 })
    expect(notes(offer(1)).slice(0, 3)).toEqual(['Price now', 'If you join', 'If you and 1 more home join'])
  })
  it('says so when joining stays inside the same range', () => {
    expect(notes(offer(5))).toEqual([
      'Already passed',
      'Already passed',
      'Already passed',
      'Price now, and if you join',
      'If you and 2 more homes join',
    ])
  })
  it('counts only other homes once this one is in', () => {
    expect(offer(2, true)).toMatchObject({ nowCents: 16500, joinCents: 16500 })
    expect(notes(offer(2, true))).toEqual([
      'Already passed',
      'Price now',
      'If 1 more home joins',
      'If 3 more homes join',
      'If 6 more homes join',
    ])
  })
  it('keeps a price that was reached after someone leaves', () => {
    expect(offer(2, false, 3)).toMatchObject({ nowCents: 15000, joinCents: 15000 })
    expect(notes(offer(2, false, 3)).slice(2)).toEqual([
      'Price now, and if you join',
      'If you and 2 more homes join',
      'If you and 5 more homes join',
    ])
  })
  it('offers nothing more when the block is full', () => {
    expect(offer(8)).toMatchObject({ nowCents: 13000, joinCents: 13000 })
    expect(notes(offer(8)).at(-1)).toBe('Price now')
  })
})

describe('what it takes for the crew to come', () => {
  it('counts homes on a normal block', () => {
    expect(minimumWords(3, false)).toBe('The crew comes if at least 3 homes join.')
  })
  it('counts neighbors when one home is the business’s own customer', () => {
    expect(minimumWords(2, true)).toBe('The block goes ahead if at least 1 neighbor joins.')
    expect(minimumWords(4, true)).toBe('The block goes ahead if at least 3 neighbors join.')
  })
})
