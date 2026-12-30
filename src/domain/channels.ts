import { MIN_ALERTS_TO_COMPARE, MIN_FLYERS_TO_COMPARE } from './config'

export interface ChannelCounts {
  alerts: number
  emailJoins: number
  flyers: number
  flyerScans: number
  flyerJoins: number
}

export interface ChannelComparison {
  /** Joins per alert or per flyer. Null when there are too few to give a rate. */
  emailRate: number | null
  flyerRate: number | null
  scanRate: number | null
  verdict: 'email' | 'flyers' | 'unclear' | 'not_enough'
}

/** The 95% Wilson range for a true rate. Unlike a plain margin of error, it holds up for small counts. */
export function likelyRange(hits: number, tries: number): [low: number, high: number] {
  const z = 1.96,
    p = hits / tries,
    z2 = z * z
  const middle = p + z2 / (2 * tries)
  const spread = z * Math.sqrt((p * (1 - p)) / tries + z2 / (4 * tries * tries))
  return [
    Math.max(0, (middle - spread) / (1 + z2 / tries)),
    Math.min(1, (middle + spread) / (1 + z2 / tries)),
  ]
}

/** One channel wins only when the two likely ranges do not overlap. */
export function compareChannels(c: ChannelCounts): ChannelComparison {
  // More responses than pieces handed out means the count of pieces is wrong, so there is no rate to give.
  const rate = (hits: number, tries: number, least: number) =>
    tries >= least && hits <= tries ? hits / tries : null
  const emailRate = rate(c.emailJoins, c.alerts, MIN_ALERTS_TO_COMPARE)
  const flyerRate = rate(c.flyerJoins, c.flyers, MIN_FLYERS_TO_COMPARE)
  const rates = { emailRate, flyerRate, scanRate: rate(c.flyerScans, c.flyers, MIN_FLYERS_TO_COMPARE) }
  if (emailRate === null || flyerRate === null) return { ...rates, verdict: 'not_enough' }
  const email = likelyRange(c.emailJoins, c.alerts),
    flyers = likelyRange(c.flyerJoins, c.flyers)
  return { ...rates, verdict: email[0] > flyers[1] ? 'email' : flyers[0] > email[1] ? 'flyers' : 'unclear' }
}
