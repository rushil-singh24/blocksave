import { eq } from 'drizzle-orm'
import { cache } from 'react'
import { TIME_ZONE } from '@/domain/config'
import { describeOffer } from '@/domain/offer'
import { serviceName } from '@/domain/services'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { site } from '@/server/runtime'
import { activeJoins, areasOf, dealUrl, pricesFor } from '@/server/services/deals'
import { joinByLink } from '@/server/services/homeowners'
import { readLinkToken } from '@/server/services/links'
import { flyerFor } from '@/server/services/visits'

/** What the link can carry: `h` and `j` are personal, `c` is a flyer code. */
export interface LinkQuery {
  h?: string
  j?: string
  c?: string
  via?: string
  left?: string
}

export const findBlock = cache((slug: string) => {
  const { business, area, deal } = schema
  const found = db
    .select({
      deal,
      shop: { name: business.name, service: business.service, customService: business.customService },
      label: area.label,
    })
    .from(deal)
    .innerJoin(business, eq(business.id, deal.businessId))
    .innerJoin(area, eq(area.id, deal.areaId))
    .where(eq(deal.slug, slug))
    .get()
  return found && { ...found, service: serviceName(found.shop.service, found.shop.customService) }
})
type Found = NonNullable<ReturnType<typeof findBlock>>

const personOf = (homeownerId: string | null) =>
  homeownerId
    ? db.select().from(schema.homeowner).where(eq(schema.homeowner.id, homeownerId)).get()
    : undefined

/** Who opened the page, and how they got here. */
function readVisitor({ deal }: Found, { h, j, c, via }: LinkQuery) {
  const homeownerId = readLinkToken(env.authSecret, deal.id, h)
  const flyer = flyerFor(db, deal.id, c)
  const mine = joinByLink(db, env.authSecret, deal.id, { h, j })
  const channel = homeownerId ? (via === 'link' ? 'link' : 'email') : flyer ? 'flyer' : 'link'
  return {
    homeownerId,
    flyer,
    mine,
    channel: channel as 'link' | 'email' | 'flyer',
    mustConfirm: mine?.wantsUpdates === true && personOf(mine.homeownerId)?.emailsStopped === true,
  }
}

/** Everything the public page shows about one block to one visitor. */
export function loadBlock(found: Found, query: LinkQuery) {
  const { deal, shop, service } = found
  const { homeownerId, flyer, mine, channel, mustConfirm } = readVisitor(found, query)
  const joins = activeJoins(db, deal.id)
  const prices = pricesFor(db, deal.id)
  const spots = Math.max(0, deal.maxHomes - joins.length)
  const isOpen = deal.state === 'open' && deal.cutoffAt > new Date()

  // A block can cover several neighborhoods, so name the one this visitor came from.
  const areas = areasOf(db, deal)
  const cameFrom = flyer?.areaId ?? personOf(homeownerId)?.areaId
  const label = (areas.find((a) => a.id === cameFrom) ?? areas[0])?.label ?? found.label

  return {
    deal,
    shop,
    service,
    label,
    prices,
    spots,
    isOpen,
    mine,
    mustConfirm,
    homes: joins.length,
    streets: areas.map((a) => a.label.split(',')[0]!),
    hasCustomer: joins.some((join) => join.channel === 'customer'),
    offer: describeOffer({
      prices,
      homes: joins.length,
      peakHomes: deal.peakHomes,
      isIn: mine !== undefined,
    }),
    cutoff: deal.cutoffAt.toLocaleString('en-US', {
      timeZone: TIME_ZONE,
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
    }),
    wentAhead: deal.state === 'confirmed' || deal.state === 'completed',
    canJoin: isOpen && !mine && spots > 0,
    hasLeft: Boolean(query.left),
    shareUrl: dealUrl(site, deal),
    /** What the join form sends back, so the join is credited to the right person and channel. */
    link: {
      via: channel,
      token: homeownerId ? (query.h ?? null) : null,
      code: flyer ? (query.c ?? null) : null,
    },
    exampleAddress: env.publicDemo ? `9001 ${label.split(',')[0]}` : undefined,
  }
}
export type Block = ReturnType<typeof loadBlock>
