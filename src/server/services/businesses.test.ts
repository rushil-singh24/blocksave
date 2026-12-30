import { verifyPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nameAreas, type CensusArea } from '@/integrations/census/client'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import {
  addShop,
  createOwnerWithShop,
  ensureAreas,
  isSameAddress,
  ownerInput,
  shopInput,
  updateShop,
} from './businesses'
import { pricesFor } from './deals'
import { getInsights, type Business } from './insights'
import { locate, type Place } from './places'

const typed = {
  shopName: 'Clear View Windows',
  service: 'window-washing',
  basePrice: '160',
  lowestPrice: '100',
  minutesPerJob: '45',
  setupMinutesSaved: '10',
  customService: '',
  crewCostPerHour: '90',
  homesPerDay: '6',
  address: '9002 Sherbrook Street',
  zip: '15217',
  radiusMiles: '8',
}
const input = shopInput.parse(typed)
const owner = ownerInput.parse({ name: 'Sal Moreno', email: ' Sal@Demo.test ', password: 'long-enough-pw' })
const FAR: Place = { matchedAddress: '1 Far Rd', areaId: 'x', lat: 47.5, lon: -111.3 }
let db: Db, place: Place

beforeEach(async () => {
  db = openDatabase(':memory:')
  migrateDatabase(db)
  await seedDemo(db)
  place = (await locate(db, typed.address))!
})

const create = async (over: Partial<typeof owner> = {}, at = place) =>
  (await createOwnerWithShop(db, { ...owner, ...over }, input, at)) as Business
const errorsFor = (over: Partial<Record<keyof typeof typed, string>>) => {
  const result = shopInput.safeParse({ ...typed, ...over })
  return result.success ? [] : result.error.issues.map((i) => i.path[0])
}

describe('shop details', () => {
  it('refuses bad numbers and marks the right field', () => {
    expect(errorsFor({})).toEqual([])
    expect(errorsFor({ lowestPrice: '161' })).toEqual(['lowestPrice'])
    expect(errorsFor({ basePrice: '' })).toContain('basePrice')
    expect(errorsFor({ basePrice: '-5' })).toContain('basePrice')
    expect(errorsFor({ basePrice: '12.50' })).toContain('basePrice')
    expect(errorsFor({ homesPerDay: '2' })).toEqual(['homesPerDay'])
    expect(errorsFor({ homesPerDay: '12', minutesPerJob: '120' })).toEqual(['homesPerDay'])
    expect(errorsFor({ service: 'toString' })).toEqual(['service'])
    expect(errorsFor({ zip: '1521' })).toEqual(['zip'])
  })
  it('reports a price conflict together with other mistakes', () => {
    expect(errorsFor({ lowestPrice: '161', zip: 'x' }).sort()).toEqual(['lowestPrice', 'zip'])
  })
  it('asks for the name of an unlisted service, and forgets it when a listed one is chosen', () => {
    const custom = (customService: string, service = 'other') =>
      shopInput.safeParse({ ...typed, service, customService })
    expect(custom('  Deck staining & sealing ').data).toMatchObject({
      service: 'other',
      customService: 'Deck staining & sealing',
    })
    expect(custom('Déneigement').success).toBe(true)
    for (const bad of [
      '',
      '   ',
      'x',
      '12',
      'a'.repeat(41),
      '<b>Decks</b>',
      'Decks\nand more',
      '{{ person.email }}',
      'https://x.test',
    ])
      expect(
        custom(bad).error?.issues.map((i) => i.path[0]),
        bad,
      ).toEqual(['customService'])
    expect(custom('Deck staining', 'plumbing').data).toMatchObject({
      service: 'plumbing',
      customService: null,
    })
    expect(shopInput.safeParse({ ...typed, service: 'other', customService: undefined }).success).toBe(false)
  })
  it('keeps the minutes saved between 0 and less than one job', () => {
    expect(errorsFor({ setupMinutesSaved: '0' })).toEqual([])
    expect(errorsFor({ setupMinutesSaved: '44' })).toEqual([])
    for (const bad of ['45', '61', '-1', '', '2.5'])
      expect(errorsFor({ setupMinutesSaved: bad })[0], bad).toBe('setupMinutesSaved')
  })
  it('refuses a short password', () => {
    expect(ownerInput.safeParse({ name: 'A', email: 'a@demo.test', password: 'short' }).success).toBe(false)
  })
})

describe('creating a shop', () => {
  it('writes a business login that works, with the shop beside it', async () => {
    const shop = await create()
    const user = db.select().from(s.user).where(eq(s.user.id, shop.ownerId)).get()!
    expect(user).toMatchObject({ role: 'business', email: 'sal@demo.test' })
    expect(shop).toMatchObject({
      basePriceCents: 16000,
      lowestPriceCents: 10000,
      baseLat: place.lat,
      isSimulated: true,
    })
    const login = db.select().from(s.account).where(eq(s.account.userId, user.id)).get()!
    expect(await verifyPassword({ hash: login.password!, password: owner.password })).toBe(true)
  })
  it('marks only .test owners as simulated', async () => {
    expect((await create({ email: 'sal@example.com' })).isSimulated).toBe(false)
  })
  it('refuses an email that is taken and changes nothing', async () => {
    const shops = db.select().from(s.business).all()
    expect(await createOwnerWithShop(db, { ...owner, email: 'dev@demo.test' }, input, place)).toBe(
      'email_taken',
    )
    expect(db.select().from(s.user).where(eq(s.user.email, 'dev@demo.test')).get()!.role).toBe('homeowner')
    expect(db.select().from(s.business).all()).toEqual(shops)
  })
  it('leaves no account behind when the shop cannot be saved', async () => {
    await expect(createOwnerWithShop(db, owner, { ...input, lowestPrice: 999 }, place)).rejects.toThrow()
    expect(db.select().from(s.user).where(eq(s.user.email, owner.email)).get()).toBeUndefined()
  })
  it('adds a shop only to a business account, and only once', () => {
    expect(addShop(db, 'demo-dev', input, place)).toBe('not_business')
    expect(addShop(db, 'nobody', input, place)).toBe('not_business')
    db.insert(s.user).values({ id: 'new', name: 'New', email: 'new@demo.test', role: 'business' }).run()
    const first = addShop(db, 'new', input, place) as Business
    expect((addShop(db, 'new', { ...input, shopName: 'Second' }, place) as Business).id).toBe(first.id)
  })
})

describe('changing a shop', () => {
  it('saves and clears a typed service', async () => {
    const other = shopInput.parse({ ...typed, service: 'other', customService: 'Deck staining' })
    const shop = (await createOwnerWithShop(db, owner, other, place)) as Business
    expect(shop).toMatchObject({ service: 'other', customService: 'Deck staining', setupMinutesSaved: 10 })
    expect(updateShop(db, shop.ownerId, input, null)).toMatchObject({
      service: 'window-washing',
      customService: null,
    })
  })
  it('changes only the owner’s shop, moves it with the address, and leaves published prices alone', async () => {
    const shop = await create()
    const maria = db.select().from(s.business).where(eq(s.business.ownerId, 'demo-maria')).get()!
    const oldDeal = db.select().from(s.deal).get()!
    const before = pricesFor(db, oldDeal.id)
    updateShop(db, 'demo-maria', { ...input, basePrice: 500 }, null)
    expect(pricesFor(db, oldDeal.id)).toEqual(before)
    expect(db.select().from(s.business).where(eq(s.business.id, maria.id)).get()).toMatchObject({
      basePriceCents: 50000,
      baseLat: maria.baseLat,
    })
    expect(db.select().from(s.business).where(eq(s.business.id, shop.id)).get()).toEqual(shop)
    expect(updateShop(db, shop.ownerId, input, FAR)).toMatchObject({ baseLat: 47.5, baseLon: -111.3 })
    expect(isSameAddress(shop, '9002  sherbrook street.')).toBe(true)
  })
})

describe('neighborhoods for a new shop', () => {
  const found = [
    {
      id: '300130001001',
      label: 'Elm St, near 59401',
      homes: 400,
      lat: 47.51,
      lon: -111.3,
      hopMinutes: 2,
      boundary: { type: 'Polygon' as const, coordinates: [] },
    },
  ]

  it('uses the ones already here without asking the Census', async () => {
    const find = vi.fn()
    const shop = await create()
    expect(await ensureAreas(db, shop, find)).toBe('ready')
    expect(find).not.toHaveBeenCalled()
    expect((await getInsights(db, estimateProvider, shop)).areas.length).toBeGreaterThan(3)
  })
  it('loads new ones for a shop somewhere else', async () => {
    const shop = await create({}, FAR)
    expect(await ensureAreas(db, shop, async () => found)).toBe('ready')
    expect((await getInsights(db, estimateProvider, shop)).areas.map((a) => a.label)).toEqual([
      'Elm St, near 59401',
    ])
  })
  it('says so when nothing is found or the service is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const shop = await create({}, FAR)
    expect(await ensureAreas(db, shop, async () => [])).toBe('none')
    expect(
      await ensureAreas(db, shop, async () => {
        throw new Error('down')
      }),
    ).toBe('failed')
  })
  it('names each area after a street inside it, never the same street twice', () => {
    const square = (id: string, west: number): CensusArea => ({
      id,
      homes: 300,
      hopMinutes: 2,
      lat: 0.5,
      lon: west + 0.5,
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [west, 0],
            [west + 1, 0],
            [west + 1, 1],
            [west, 1],
            [west, 0],
          ],
        ],
      },
    })
    const names = nameAreas(
      [square('a', 0), square('b', 1), square('c', 5)],
      [
        {
          name: 'Long Rd',
          points: [
            { lat: 0.5, lon: 0.5 },
            { lat: 0.5, lon: 1.5 },
          ],
        },
        { name: 'Side St', points: [{ lat: 0.2, lon: 1.2 }] },
      ],
    )
    expect([...names]).toEqual([
      ['a', 'Long Rd'],
      ['b', 'Side St'],
    ])
  })
})
