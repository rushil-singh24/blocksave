import { describe, expect, it } from 'vitest'
import { centsFrom } from './money'
import { hideSmall, reachText } from './reach'

const area = (label: string, people: number) => ({ label, people: hideSmall(people) })

describe('who hears about a block', () => {
  it('hides every count from 1 to 4', () => {
    expect([0, 1, 4, 5, 13].map(hideSmall)).toEqual([0, null, null, 5, 13])
  })
  it('never folds a hidden count into a total', () => {
    expect(reachText([area('Oak St, North', 13), area('Elm St, East', 9)])).toBe('22 people')
    for (const small of [1, 2, 3, 4])
      expect(reachText([area('Oak St, North', 13), area('Elm St, East', small)])).toBe(
        '13 people, and fewer than 5 in Elm St',
      )
    expect(reachText([area('Oak St', 13), area('Elm St', 2), area('Ash St', 1), area('Fir St', 4)])).toBe(
      '13 people, and fewer than 5 in each of Elm St, Ash St and Fir St',
    )
    expect(reachText([area('Oak St', 3)])).toBe('Fewer than 5 people')
    expect(reachText([area('Oak St', 0), area('Elm St', 3)])).toBe('Fewer than 5 people in Elm St')
    expect(reachText([area('Oak St', 0)])).toBeNull()
  })
})

describe('prices typed in whole dollars', () => {
  it('reads what people type and refuses the rest', () => {
    expect(['149', ' $149 ', '1,200', '149.00', '0'].map(centsFrom)).toEqual([14900, 14900, 120000, 14900, 0])
    for (const bad of ['', '149.50', '19.9', 'free', '-5', '1e3', '12.345', '1,20', '149 dollars'])
      expect(centsFrom(bad)).toBeNull()
  })
})
