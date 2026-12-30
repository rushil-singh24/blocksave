import { MIN_ALERTS_TO_COMPARE, PRIVACY_FLOOR } from './config'
import type { PriceLevel } from './pricing'

export interface BlockFigures {
  homes: number
  priceCents: number
  revenueCents: number
  /** What one home alone would have paid. The frozen table holds the shop's base price as it was at publish. */
  soloPriceCents: number
  discountCents: number
  /** Driving avoided, compared with a separate trip to each home. */
  savedMinutes: number
}

/** Money and time for serving `homes`. Everyone pays the price of the most homes that ever joined. */
export function blockFigures(prices: PriceLevel[], peakHomes: number, homes: number): BlockFigures {
  const at = (n: number) => prices[Math.min(Math.max(n, 1), prices.length) - 1]!
  const { priceCents } = at(Math.max(peakHomes, homes))
  const soloPriceCents = at(1).priceCents
  return {
    homes,
    priceCents,
    soloPriceCents,
    revenueCents: homes * priceCents,
    discountCents: homes * (soloPriceCents - priceCents),
    savedMinutes: homes < 1 ? 0 : at(homes).savedMinutes,
  }
}

export interface Responses {
  alerted: number
  engaged: number
}

/** What one block changed about a neighborhood's response rate. `before` leaves this block out. */
export function lessonFrom(place: string, before: Responses, block: Responses): string {
  if (block.alerted === 0)
    return `No email responses to this block have been read back yet. Refresh responses on the ranking to see what changed.`
  const now = { alerted: before.alerted + block.alerted, engaged: before.engaged + block.engaged }
  // With so few alerts, a before and after would give away how many people were alerted.
  if (block.alerted < PRIVACY_FLOOR || now.alerted < MIN_ALERTS_TO_COMPARE)
    return `Too few people were alerted to learn much about ${place} from this block.`
  const percent = (r: Responses) => Math.round((r.engaged / r.alerted) * 100)
  if (before.alerted < MIN_ALERTS_TO_COMPARE)
    return `${percent(now)}% of alerts in ${place} have had a response. There were too few before this block to compare.`
  const [was, is] = [percent(before), percent(now)]
  if (was === is) return `The response rate in ${place} stayed at ${is}%.`
  return `The response rate in ${place} went ${is > was ? 'up' : 'down'} from ${was}% to ${is}% with this block.`
}
