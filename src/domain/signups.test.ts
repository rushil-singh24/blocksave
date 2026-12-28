import { describe, expect, it } from 'vitest'
import { signupBand } from './signups'

describe('signupBand', () => {
  it('gives every count under 5 the same band', () => {
    expect([0, 1, 2, 3, 4].map(signupBand)).toEqual([0, 0, 0, 0, 0])
  })
  it('matches the ranges in the legend', () => {
    expect([5, 7, 8, 11, 12, 19, 20, 49, 50, 900].map(signupBand)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
  })
})
