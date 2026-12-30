import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { milesBetween } from '@/domain/geo'
import { SERVICES, type Service } from '@/domain/services'
import { findAreasNear } from '@/integrations/census/client'
import type { Db } from '../db/client'
import { account, area, business, user } from '../db/schema'
import type { Business } from './insights'
import { normalizeAddress, type Place } from './places'

/** A whole number typed into a form. An empty box is a missing answer, not a zero. */
const whole = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,6}$/, message)
    .transform(Number)
    .pipe(z.number().min(min, message).max(max, message))

const MAX_WORK_MINUTES = 12 * 60
/** Shown to homeowners and put in emails, so letters, numbers and simple punctuation only. */
const CUSTOM_SERVICE = /^(?=.*\p{L})[\p{L}\p{N}][\p{L}\p{N} &,.'’()/+-]{1,39}$/u

/** Money is typed in whole dollars and stored in cents. */
export const shopInput = z
  .object({
    shopName: z.string().trim().min(2, 'Enter your business name').max(80, 'Use 80 characters or fewer'),
    service: z.enum(Object.keys(SERVICES) as [Service, ...Service[]], 'Choose a service'),
    customService: z.string().trim().default(''),
    basePrice: whole(10, 10_000, 'Enter whole dollars, from 10 to 10,000'),
    lowestPrice: whole(1, 10_000, 'Enter whole dollars, from 1 to 10,000'),
    minutesPerJob: whole(5, 480, 'Enter minutes, from 5 to 480'),
    setupMinutesSaved: whole(0, 60, 'Enter minutes, from 0 to 60'),
    crewCostPerHour: whole(10, 1_000, 'Enter whole dollars, from 10 to 1,000'),
    // The planner judges a day by whether it can reach 3 homes, and one block holds at most 12.
    homesPerDay: whole(3, 12, 'Enter a number from 3 to 12'),
    address: z
      .string()
      .trim()
      .min(5, 'Enter your shop’s street address')
      .max(200, 'That address is too long'),
    zip: z
      .string()
      .trim()
      .regex(/^\d{5}$/, 'Enter a 5-digit ZIP'),
    radiusMiles: whole(1, 50, 'Enter whole miles, from 1 to 50'),
  })
  .refine((s) => s.lowestPrice <= s.basePrice, {
    path: ['lowestPrice'],
    message: 'Must be the usual price or less',
    when: ({ value }) => bothNumbers(value, 'lowestPrice', 'basePrice'),
  })
  .refine((s) => s.homesPerDay * s.minutesPerJob <= MAX_WORK_MINUTES, {
    path: ['homesPerDay'],
    message: 'That is over 12 hours of work in a day. Lower this or the minutes per job',
    when: ({ value }) => bothNumbers(value, 'homesPerDay', 'minutesPerJob'),
  })
  .refine((s) => s.setupMinutesSaved < s.minutesPerJob, {
    path: ['setupMinutesSaved'],
    message: 'Must be less than the minutes per job',
    when: ({ value }) => bothNumbers(value, 'setupMinutesSaved', 'minutesPerJob'),
  })
  .refine((s) => s.service !== 'other' || CUSTOM_SERVICE.test(s.customService), {
    path: ['customService'],
    message: 'Enter 2 to 40 letters or numbers, such as Deck staining',
    when: ({ value }) => typeof (value as { customService?: unknown }).customService === 'string',
  })
  // A name typed for `other` must not outlive a switch to a listed service.
  .transform((s) => ({ ...s, customService: s.service === 'other' ? s.customService : null }))

/** Lets the two-field checks run even while other fields still have errors. */
function bothNumbers(value: unknown, a: string, b: string): boolean {
  const fields = value as Record<string, unknown>
  return typeof fields[a] === 'number' && typeof fields[b] === 'number'
}

export const ownerInput = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(80, 'Use 80 characters or fewer'),
  email: z.string().trim().toLowerCase().pipe(z.email('Enter an email address, like name@example.com')),
  password: z.string().min(10, 'Use at least 10 characters').max(128, 'Use 128 characters or fewer'),
})

export type ShopInput = z.output<typeof shopInput>
export type OwnerInput = z.output<typeof ownerInput>

const shopColumns = (input: ShopInput) => ({
  name: input.shopName,
  service: input.service,
  customService: input.customService,
  setupMinutesSaved: input.setupMinutesSaved,
  basePriceCents: input.basePrice * 100,
  lowestPriceCents: input.lowestPrice * 100,
  minutesPerJob: input.minutesPerJob,
  crewCostPerHourCents: input.crewCostPerHour * 100,
  homesPerDay: input.homesPerDay,
  baseAddress: input.address,
  serviceZip: input.zip,
  serviceRadiusMiles: input.radiusMiles,
})

/** .test is reserved and can never receive mail, so those owners are always part of a demo. */
const newShop = (owner: { id: string; email: string }, input: ShopInput, place: Place) => ({
  ...shopColumns(input),
  ownerId: owner.id,
  baseLat: place.lat,
  baseLon: place.lon,
  isSimulated: owner.email.endsWith('.test'),
})

/**
 * Writes the login and the shop together, so a failure leaves neither.
 * Better Auth's own sign-up cannot join a transaction or set a role, so this writes the same rows it would.
 */
export async function createOwnerWithShop(
  db: Db,
  owner: OwnerInput,
  input: ShopInput,
  place: Place,
): Promise<Business | 'email_taken'> {
  const password = await hashPassword(owner.password)
  return db.transaction(
    (tx) => {
      if (tx.select({ id: user.id }).from(user).where(eq(user.email, owner.email)).get()) return 'email_taken'
      const id = randomUUID()
      tx.insert(user).values({ id, name: owner.name, email: owner.email, role: 'business' }).run()
      tx.insert(account)
        .values({
          id: randomUUID(),
          accountId: id,
          providerId: 'credential',
          userId: id,
          password,
          updatedAt: new Date(),
        })
        .run()
      return tx
        .insert(business)
        .values(newShop({ id, email: owner.email }, input, place))
        .returning()
        .get()
    },
    { behavior: 'immediate' },
  )
}

/** For a business account that has no shop yet. Checks the stored role, and gives back the existing shop if there is one. */
export function addShop(db: Db, ownerId: string, input: ShopInput, place: Place): Business | 'not_business' {
  return db.transaction(
    (tx) => {
      const owner = tx.select().from(user).where(eq(user.id, ownerId)).get()
      if (owner?.role !== 'business') return 'not_business'
      return (
        tx.select().from(business).where(eq(business.ownerId, ownerId)).get() ??
        tx
          .insert(business)
          .values(newShop(owner, input, place))
          .returning()
          .get()
      )
    },
    { behavior: 'immediate' },
  )
}

export const isSameAddress = (shop: Business, address: string) =>
  normalizeAddress(shop.baseAddress) === normalizeAddress(address)

/** Published blocks keep the prices frozen in `deal_price`. `place` is null when the address did not change. */
export function updateShop(db: Db, ownerId: string, input: ShopInput, place: Place | null): Business {
  return db
    .update(business)
    .set({ ...shopColumns(input), ...(place && { baseLat: place.lat, baseLon: place.lon }) })
    .where(eq(business.ownerId, ownerId))
    .returning()
    .get()!
}

/** With fewer neighborhoods than this in reach there is nothing to rank, so we look for more. */
export const FEW_AREAS = 3
const NEW_AREAS = 12

export type AreaLookup = 'ready' | 'none' | 'failed'

/** Gives a shop in a new place neighborhoods to compare. Never throws: a shop is still set up when the Census cannot be reached. */
export async function ensureAreas(
  db: Db,
  shop: Business,
  find: typeof findAreasNear = findAreasNear,
): Promise<AreaLookup> {
  const base = { lat: shop.baseLat, lon: shop.baseLon }
  const inReach = db
    .select({ lat: area.lat, lon: area.lon })
    .from(area)
    .all()
    .filter((a) => milesBetween(base, a) <= shop.serviceRadiusMiles).length
  if (inReach >= FEW_AREAS) return 'ready'
  try {
    const found = await find({
      shop: base,
      radiusMiles: shop.serviceRadiusMiles,
      zip: shop.serviceZip,
      limit: NEW_AREAS,
    })
    if (!found.length) return 'none'
    db.insert(area).values(found).onConflictDoNothing().run()
    return 'ready'
  } catch (error) {
    console.error('Neighborhood lookup failed:', error instanceof Error ? error.message : error)
    return 'failed'
  }
}
