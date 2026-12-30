import { beforeEach, describe, expect, it } from 'vitest'
import { migrateDatabase, openDatabase, type Db } from './client'
import * as s from './schema'

let db: Db
beforeEach(() => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  db.insert(s.user).values({ id: 'u', name: 'Maria', email: 'maria@demo.test', role: 'business' }).run()
  db.insert(s.area)
    .values({ id: 'a', label: 'Test street', homes: 400, lat: 40.4, lon: -79.9, hopMinutes: 3, boundary: {} })
    .run()
  db.insert(s.business)
    .values({
      id: 'b',
      ownerId: 'u',
      name: 'Test Gutters',
      service: 'gutter-cleaning',
      basePriceCents: 14000,
      lowestPriceCents: 9500,
      minutesPerJob: 45,
      crewCostPerHourCents: 6000,
      baseAddress: 'x',
      baseLat: 40.4,
      baseLon: -79.9,
      serviceZip: '15217',
      serviceRadiusMiles: 10,
      homesPerDay: 8,
    })
    .run()
  db.insert(s.deal)
    .values({
      id: 'd',
      slug: 'd',
      businessId: 'b',
      areaId: 'a',
      serviceDate: '2027-01-20',
      windowStart: '09:00',
      windowEnd: '15:00',
      minHomes: 2,
      maxHomes: 5,
      cutoffAt: new Date(),
      customerShare: 0.5,
      roundTripMinutes: 30,
    })
    .run()
  db.insert(s.homeowner)
    .values({
      id: 'h',
      name: 'Dev',
      address: '1 Test St',
      lat: 40.4,
      lon: -79.9,
      areaId: 'a',
      signupSource: 'link',
    })
    .run()
})

const join = (id: string) =>
  db
    .insert(s.dealJoin)
    .values({
      id,
      dealId: 'd',
      homeownerId: 'h',
      homeKey: '1 test st',
      name: 'Dev',
      address: '1 Test St',
      lat: 40.4,
      lon: -79.9,
      channel: 'link',
    })
    .run()

describe('schema', () => {
  it('allows one active join per home, and rejoining after a cancellation', () => {
    join('j1')
    expect(() => join('j2')).toThrow()
    db.update(s.dealJoin).set({ cancelledAt: new Date() }).run()
    expect(() => join('j3')).not.toThrow()
  })
  it('rejects a lowest price above the base price', () => {
    expect(() => db.update(s.business).set({ lowestPriceCents: 20000 }).run()).toThrow()
  })
  it('enforces foreign keys', () => {
    expect(() => db.update(s.deal).set({ areaId: 'missing' }).run()).toThrow()
  })
})
