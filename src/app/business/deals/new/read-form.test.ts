import { describe, expect, it } from 'vitest'
import { addDays, localDate } from '@/domain/dates'
import { readDealForm } from './read-form'

const date = addDays(localDate(new Date()), 20)
function filled(over: Record<string, string | string[]> = {}) {
  const form = new FormData()
  const values = {
    areaId: 'a',
    serviceDate: date,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: '2',
    maxHomes: '8',
    cutoffDate: addDays(date, -2),
    customerShare: '0.7',
    price: ['189', '149', '140', '130', '120'],
    ...over,
  }
  for (const [name, value] of Object.entries(values)) for (const v of [value].flat()) form.append(name, v)
  return form
}

describe('the block builder form', () => {
  it('reads dollars as cents, and every ticked neighborhood', () => {
    expect(readDealForm(filled({ extraAreaIds: ['b', 'c'], jobId: 'j' }))).toMatchObject({
      ok: true,
      data: { ownPrices: [18900, 14900, 14000, 13000, 12000], extraAreaIds: ['b', 'c'], jobId: 'j' },
    })
    expect(readDealForm(filled())).toMatchObject({ ok: true, data: { extraAreaIds: [], jobId: undefined } })
  })
  it('reports a bad price along with every other problem', () => {
    const result = readDealForm(filled({ price: ['189', '118.50'], minHomes: '1', cutoffDate: date }))
    expect(result.ok ? {} : Object.keys(result.errors).sort()).toEqual([
      'cutoffDate',
      'minHomes',
      'ownPrices',
    ])
  })
  it('refuses more neighborhoods than one trip can take', () => {
    expect(readDealForm(filled({ extraAreaIds: ['b', 'c', 'd', 'e', 'f'] }))).toMatchObject({
      ok: false,
      errors: { extraAreaIds: [expect.stringContaining('up to 4')] },
    })
  })
})
