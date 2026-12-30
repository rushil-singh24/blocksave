import { and, eq, ne } from 'drizzle-orm'
import { MIN_ALERTS_TO_COMPARE, MIN_COMPANIES_TO_SHOW, PRIVACY_FLOOR } from '@/domain/config'
import { milesBetween } from '@/domain/geo'
import { serviceName } from '@/domain/services'
import type { Db } from '../db/client'
import { area, business, deal, engagement, homeowner, type JOIN_CHANNELS } from '../db/schema'
import { activeJoins, type Deal } from './deals'
import { homeAreas } from './home-area'
import type { Business } from './insights'
import { blockResults, tally } from './results'

export interface OwnArea {
  areaId: string
  label: string
  visits: number
  homes: number
  revenueCents: number
  lastVisit: string | null
  /** Null means fewer than 5, and the real number stays on the server. */
  alerts: number | null
  /** Share of alerted homes that clicked or joined. Null when there are too few to say. */
  responseRate: number | null
}

export interface Customer {
  joinId: string
  dealId: string
  name: string
  address: string
  label: string
  servedOn: string
  priceCents: number
  channel: (typeof JOIN_CHANNELS)[number]
}

export interface Month {
  /** YYYY-MM */
  month: string
  revenueCents: number
  homes: number
}

export interface OwnResults {
  revenueCents: number
  homes: number
  savedMinutes: number
  /** Blocks that got enough homes, out of every block opened. */
  blocks: { filled: number; opened: number; stillOpen: number; completed: number }
  months: Month[]
  areas: OwnArea[]
  customers: Customer[]
}

const labelsOf = (db: Db) =>
  new Map(
    db
      .select({ id: area.id, label: area.label })
      .from(area)
      .all()
      .map((a) => [a.id, a.label]),
  )

/** Each home served on a completed block, with the neighborhood it counts under. */
function servedHomes(db: Db, d: Deal) {
  const { ofJoin } = homeAreas(db, d)
  return activeJoins(db, d.id)
    .filter((j) => j.servedAt)
    .map((j) => ({ ...j, areaId: ofJoin(j) }))
}

/** Every month from the first work to the last, so a quiet month shows as one. */
function byMonth(served: { servedOn: string; priceCents: number }[]): Month[] {
  const dates = served.map((c) => c.servedOn.slice(0, 7)).sort()
  const months: Month[] = []
  for (let month = dates[0]; month && month <= dates.at(-1)!;) {
    const here = served.filter((c) => c.servedOn.startsWith(month!))
    months.push({
      month,
      homes: here.length,
      revenueCents: here.reduce((total, c) => total + c.priceCents, 0),
    })
    const [y, m] = month.split('-').map(Number) as [number, number]
    month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  }
  return months
}

/** What this business did on its own blocks. Money and time come from the same figures as each block's Results page. */
export function ownResults(db: Db, businessId: string): OwnResults {
  const labels = labelsOf(db)
  const deals = db
    .select()
    .from(deal)
    .where(and(eq(deal.businessId, businessId), ne(deal.state, 'draft')))
    .all()
  const responses = db
    .select({
      dealId: engagement.dealId,
      homeownerId: engagement.homeownerId,
      kind: engagement.kind,
      homeAreaId: homeowner.areaId,
    })
    .from(engagement)
    .innerJoin(deal, eq(deal.id, engagement.dealId))
    .innerJoin(homeowner, eq(homeowner.id, engagement.homeownerId))
    .where(eq(deal.businessId, businessId))
    .all()

  const areas = new Map<string, OwnArea & { engaged: number; hasSmallBlock: boolean }>()
  const customers: Customer[] = []
  let savedMinutes = 0
  for (const d of deals) {
    const { offered, ofAlert } = homeAreas(db, d)
    const isDone = d.state === 'completed'
    const { priceCents, savedMinutes: saved } = blockResults(db, d).figures
    const served = isDone ? servedHomes(db, d) : []
    if (isDone) savedMinutes += saved
    customers.push(
      ...served.map((j) => ({
        joinId: j.id,
        dealId: d.id,
        name: j.name,
        address: j.address,
        label: labels.get(j.areaId)!,
        servedOn: d.serviceDate,
        priceCents,
        channel: j.channel,
      })),
    )

    for (const areaId of offered) {
      const a = areas.get(areaId) ?? {
        areaId,
        label: labels.get(areaId)!,
        visits: 0,
        homes: 0,
        revenueCents: 0,
        lastVisit: null,
        alerts: 0,
        responseRate: null,
        engaged: 0,
        hasSmallBlock: false,
      }
      areas.set(areaId, a)
      const homes = served.filter((j) => j.areaId === areaId).length
      if (homes) {
        a.visits++
        a.homes += homes
        a.revenueCents += homes * priceCents
        if (!a.lastVisit || d.serviceDate > a.lastVisit) a.lastVisit = d.serviceDate
      }
      const { alerted, engaged } = tally(
        responses.filter((r) => r.dealId === d.id && ofAlert(r.homeAreaId) === areaId),
      )
      // As on the email or flyers page, 1 to 4 alerts from one block never enter a total.
      if (alerted >= PRIVACY_FLOOR) {
        a.alerts! += alerted
        a.engaged += engaged
      } else if (alerted > 0) a.hasSmallBlock = true
    }
  }

  const count = (...states: Deal['state'][]) => deals.filter((d) => states.includes(d.state)).length
  return {
    revenueCents: customers.reduce((total, c) => total + c.priceCents, 0),
    homes: customers.length,
    savedMinutes,
    blocks: {
      filled: count('confirmed', 'completed'),
      opened: deals.length,
      stillOpen: count('open'),
      completed: count('completed'),
    },
    months: byMonth(customers),
    areas: [...areas.values()]
      .map(({ engaged, hasSmallBlock, ...a }) => ({
        ...a,
        alerts: a.alerts === 0 && hasSmallBlock ? null : a.alerts,
        responseRate: a.alerts! >= MIN_ALERTS_TO_COMPARE ? engaged / a.alerts! : null,
      }))
      .sort(
        (a, b) =>
          b.revenueCents - a.revenueCents ||
          b.homes - a.homes ||
          (b.responseRate ?? 0) - (a.responseRate ?? 0) ||
          a.label.localeCompare(b.label),
      ),
    customers: customers.sort(
      (a, b) =>
        b.servedOn.localeCompare(a.servedOn) ||
        a.address.localeCompare(b.address, undefined, { numeric: true }),
    ),
  }
}

export interface SharedArea {
  areaId: string
  label: string
  visits: number
  homes: number
  companies: number
  /** Most common first. Only names, because a count could belong to one company. */
  services: string[]
}

export interface Shared {
  areas: SharedArea[]
  /** Neighborhoods with too few companies. Whether that is none or two is not said. */
  hidden: string[]
  isSimulated: boolean
}

const MAX_SERVICES = 3

/**
 * What every company together did in the neighborhoods this shop can reach.
 * An owner knows their own numbers and can subtract them, so what is left must still mix several companies.
 */
export function acrossBlockSave(db: Db, shop: Business): Shared {
  const work = new Map<
    string,
    { businessId: string; service: string; homes: number; isSimulated: boolean }[]
  >()
  const done = db
    .select({ deal, service: business.service })
    .from(deal)
    .innerJoin(business, eq(business.id, deal.businessId))
    .where(eq(deal.state, 'completed'))
    .all()
  for (const { deal: d, service } of done) {
    const homes = new Map<string, number>()
    for (const j of servedHomes(db, d)) homes.set(j.areaId, (homes.get(j.areaId) ?? 0) + 1)
    for (const [areaId, n] of homes)
      work.set(areaId, [
        ...(work.get(areaId) ?? []),
        { businessId: d.businessId, service, homes: n, isSimulated: d.isSimulated },
      ])
  }

  const shared: Shared = { areas: [], hidden: [], isSimulated: false }
  const base = { lat: shop.baseLat, lon: shop.baseLon }
  for (const a of db.select().from(area).all()) {
    const visits = work.get(a.id) ?? []
    if (milesBetween(base, a) > shop.serviceRadiusMiles && !visits.some((v) => v.businessId === shop.id))
      continue
    const companies = new Set(visits.map((v) => v.businessId))
    const others = [...companies].filter((id) => id !== shop.id).length
    if (others < MIN_COMPANIES_TO_SHOW) {
      shared.hidden.push(a.label)
      continue
    }
    const byService = new Map<string, number>()
    for (const v of visits) byService.set(v.service, (byService.get(v.service) ?? 0) + 1)
    // An owner's own wording for "other" could give them away, so it stays "Other".
    const services = [...byService]
      .map(([key, n]) => ({ name: serviceName(key), n }))
      .sort((x, y) => y.n - x.n || x.name.localeCompare(y.name))
    shared.areas.push({
      areaId: a.id,
      label: a.label,
      visits: visits.length,
      homes: visits.reduce((total, v) => total + v.homes, 0),
      companies: companies.size,
      services: services.slice(0, MAX_SERVICES).map((s) => s.name),
    })
    if (visits.some((v) => v.isSimulated)) shared.isSimulated = true
  }
  shared.areas.sort((a, b) => b.homes - a.homes || b.visits - a.visits || a.label.localeCompare(b.label))
  shared.hidden.sort((a, b) => a.localeCompare(b))
  return shared
}
