import { expect, it } from 'vitest'
import { SERVICE_KEYS } from '@/domain/services'
import { SERVICE_GROUPS } from './service-groups'

it('lists every service once, with other left for the end', () => {
  const listed = SERVICE_GROUPS.flatMap((g) => g.services)
  expect([...listed, 'other'].sort()).toEqual([...SERVICE_KEYS].sort())
})
