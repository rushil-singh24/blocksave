/**
 * Older completed blocks for Maria and for six invented companies, so the dashboard has a past to show.
 * No homeowners, alerts, events or flyers are created here, so none of it can reach Klaviyo or change a response rate.
 */
import { addDays, localDate, localTime, weekOf, workDay } from '@/domain/dates'
import type { Shape } from '@/domain/geo'
import { priceTable } from '@/domain/pricing'
import type { Service } from '@/domain/services'
import { estimateProvider } from '@/integrations/routing/provider'
import areas from '../../../fixtures/areas.json'
import type { Db } from '../db/client'
import * as s from '../db/schema'
import type { Business } from '../services/insights'
import { normalizeAddress, roundTrip } from '../services/places'
import { pointInside, randomFrom } from './random'

const SOLWAY = '420031403003',
  SHERBROOK = '420031408003',
  ELMER = '420030703001',
  MINNESOTA = '420031517003',
  HARTWOOD = '420031412003',
  GRAFTON = '420031106002',
  HAREX = '420031918001'

/** Weeks ago, neighborhood, homes served, and whether the first home was booked outside BlockSave. */
type PastBlock = [weeksAgo: number, areaId: string, homes: number, hadCustomer?: boolean]

const MARIA: PastBlock[] = [
  [20, SOLWAY, 4, true],
  [16, MINNESOTA, 5, true],
  [13, ELMER, 3, true],
]

type Company = Pick<
  Business,
  | 'name'
  | 'basePriceCents'
  | 'lowestPriceCents'
  | 'minutesPerJob'
  | 'setupMinutesSaved'
  | 'crewCostPerHourCents'
  | 'homesPerDay'
  | 'baseLat'
  | 'baseLon'
> & { id: string; owner: string; service: Service; past: PastBlock[] }

/** Grafton Street and Harex Way stay under the number of companies we need before showing combined totals. */
const COMPANIES: Company[] = [
  {
    id: 'sample-cleaning',
    name: 'Tidy Finch House Cleaning',
    owner: 'Nadia Osei',
    service: 'house-cleaning',
    basePriceCents: 16000,
    lowestPriceCents: 11000,
    minutesPerJob: 90,
    setupMinutesSaved: 5,
    crewCostPerHourCents: 7000,
    homesPerDay: 5,
    baseLat: 40.459,
    baseLon: -79.982,
    past: [
      [17, SOLWAY, 4],
      [11, SHERBROOK, 3],
      [9, ELMER, 5],
      [5, SOLWAY, 5],
      [3, HARTWOOD, 3],
    ],
  },
  {
    id: 'sample-lawn',
    name: 'Clover Row Lawn Care',
    owner: 'Pete Marchetti',
    service: 'lawn-care',
    basePriceCents: 6500,
    lowestPriceCents: 4000,
    minutesPerJob: 35,
    setupMinutesSaved: 8,
    crewCostPerHourCents: 8000,
    homesPerDay: 10,
    baseLat: 40.397,
    baseLon: -79.944,
    past: [
      [19, MINNESOTA, 6],
      [18, SOLWAY, 7],
      [15, SHERBROOK, 5],
      [12, HARTWOOD, 6],
      [10, SOLWAY, 6],
      [8, MINNESOTA, 5],
    ],
  },
  {
    id: 'sample-hvac',
    name: 'Warm Lantern Heating and Air',
    owner: 'Joyce Tran',
    service: 'hvac-service',
    basePriceCents: 14900,
    lowestPriceCents: 9900,
    minutesPerJob: 60,
    setupMinutesSaved: 5,
    crewCostPerHourCents: 11000,
    homesPerDay: 6,
    baseLat: 40.477,
    baseLon: -79.919,
    past: [
      [14, ELMER, 4],
      [10, SHERBROOK, 3],
      [7, SOLWAY, 5],
      [6, GRAFTON, 3],
      [4, ELMER, 4],
    ],
  },
  {
    id: 'sample-windows',
    name: 'Bright Sash Window Washing',
    owner: 'Arjun Mehta',
    service: 'window-washing',
    basePriceCents: 17500,
    lowestPriceCents: 11500,
    minutesPerJob: 70,
    setupMinutesSaved: 10,
    crewCostPerHourCents: 9000,
    homesPerDay: 6,
    baseLat: 40.418,
    baseLon: -80.029,
    past: [
      [16, SOLWAY, 3],
      [12, ELMER, 4],
      [9, HAREX, 3],
      [6, SHERBROOK, 4],
      [3, MINNESOTA, 3],
    ],
  },
  {
    id: 'sample-pests',
    name: 'Quiet Porch Pest Control',
    owner: 'Lena Kovacs',
    service: 'pest-control',
    basePriceCents: 12500,
    lowestPriceCents: 8000,
    minutesPerJob: 40,
    setupMinutesSaved: 5,
    crewCostPerHourCents: 9500,
    homesPerDay: 8,
    baseLat: 40.436,
    baseLon: -79.864,
    past: [
      [13, HARTWOOD, 4],
      [11, MINNESOTA, 4],
      [8, SOLWAY, 5],
      [5, ELMER, 3],
    ],
  },
  {
    id: 'sample-washing',
    name: 'Slate Step Pressure Washing',
    owner: 'Marcus Bell',
    service: 'pressure-washing',
    basePriceCents: 22000,
    lowestPriceCents: 14000,
    minutesPerJob: 75,
    setupMinutesSaved: 15,
    crewCostPerHourCents: 9000,
    homesPerDay: 5,
    baseLat: 40.409,
    baseLon: -79.908,
    past: [
      [15, SOLWAY, 3],
      [14, GRAFTON, 3],
      [7, HARTWOOD, 3],
    ],
  },
]

const FIRST = [
  'Alma',
  'Bruno',
  'Celia',
  'Derek',
  'Edie',
  'Frank',
  'Gita',
  'Howard',
  'Ines',
  'Joel',
  'Kira',
  'Lou',
  'Marta',
]
const LAST = ['Avery', 'Bishop', 'Cruz', 'Dunn', 'Ellis', 'Fenn', 'Gallo', 'Hsu', 'Ivers', 'Joshi', 'Kemp']

export async function seedPastWork(db: Db, maria: Business, now: Date) {
  // Its own sequence of numbers, so adding work here never moves the homeowners in the main story.
  const random = randomFrom(4121927)
  let n = 0

  const addBlock = async (shop: Business, [weeksAgo, areaId, homes, hadCustomer]: PastBlock) => {
    const place = areas.find((a) => a.id === areaId)!
    const serviceDate = workDay(weekOf(addDays(localDate(now), -7 * weeksAgo)).start)
    const opened = localTime(addDays(serviceDate, -9), '10:00')
    const drive = await roundTrip(db, estimateProvider, { lat: shop.baseLat, lon: shop.baseLon }, place)
    const dealId = `${shop.id}-past-${weeksAgo}`
    const [windowStart, windowEnd] = ['09:00', '16:00']
    db.insert(s.deal)
      .values({
        id: dealId,
        slug: dealId,
        businessId: shop.id,
        areaId,
        state: 'completed',
        serviceDate,
        windowStart,
        windowEnd,
        minHomes: hadCustomer ? 2 : 3,
        maxHomes: 8,
        cutoffAt: localTime(addDays(serviceDate, -2), '20:00'),
        customerShare: 0.7,
        roundTripMinutes: drive.minutes,
        peakHomes: homes,
        publishedAt: opened,
        isSimulated: true,
        createdAt: opened,
      })
      .run()
    db.insert(s.dealPrice)
      .values(
        priceTable(8, {
          ...shop,
          customerShare: 0.7,
          roundTripMinutes: drive.minutes,
          hopMinutes: place.hopMinutes,
        }).map((p) => ({ dealId, ...p })),
      )
      .run()
    db.insert(s.flyerBatch).values({ code: dealId, dealId, areaId }).run()
    for (let i = 0; i < homes; i++) {
      n++
      const isCustomer = hadCustomer === true && i === 0
      const address = `${500 + n * 2} Simulated House, ${place.label.split(',')[0]}, Pittsburgh, PA`
      const home = {
        name: `${FIRST[n % FIRST.length]} ${LAST[n % LAST.length]}`,
        address,
        ...pointInside(place.boundary as Shape, random),
      }
      const { name, ...where } = home
      if (isCustomer)
        db.insert(s.job)
          .values({
            id: `job-${dealId}`,
            businessId: shop.id,
            customerName: name,
            ...where,
            areaId,
            serviceDate,
            windowStart,
            windowEnd,
            dealId,
            isSimulated: true,
            createdAt: opened,
          })
          .run()
      db.insert(s.dealJoin)
        .values({
          dealId,
          ...home,
          homeKey: normalizeAddress(address),
          channel: isCustomer ? 'customer' : 'link',
          servedAt: localTime(serviceDate, windowEnd),
          createdAt: new Date(opened.getTime() + i * 5 * 3_600_000),
        })
        .run()
    }
  }

  for (const block of MARIA) await addBlock(maria, block)
  for (const { owner, past, ...company } of COMPANIES) {
    // A user row with no password, so nobody can sign in as a sample company.
    const ownerId = `owner-${company.id}`
    db.insert(s.user)
      .values({
        id: ownerId,
        name: owner,
        email: `${company.id}@demo.test`,
        emailVerified: true,
        role: 'business',
      })
      .run()
    const shop = db
      .insert(s.business)
      .values({
        ...company,
        ownerId,
        baseAddress: 'Simulated shop in Pittsburgh',
        serviceZip: '15217',
        serviceRadiusMiles: 10,
        isSimulated: true,
      })
      .returning()
      .get()
    for (const block of past) await addBlock(shop, block)
  }
}
