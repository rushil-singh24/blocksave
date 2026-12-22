import { createHmac, timingSafeEqual } from 'node:crypto'

const sign = (secret: string, dealId: string, homeownerId: string) =>
  createHmac('sha256', secret).update(`deal-link:${dealId}:${homeownerId}`).digest('base64url').slice(0, 22)

/** A personal link that lets a homeowner join from an email without signing in. Valid for one deal. */
export const linkToken = (secret: string, dealId: string, homeownerId: string) => `${homeownerId}.${sign(secret, dealId, homeownerId)}`

export function readLinkToken(secret: string, dealId: string, token: string | null | undefined): string | null {
  const [homeownerId, signature] = token?.split('.') ?? []
  if (!homeownerId || !signature) return null
  const expected = Buffer.from(sign(secret, dealId, homeownerId))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected) ? homeownerId : null
}
