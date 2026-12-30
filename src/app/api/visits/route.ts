import { eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { z } from 'zod'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { readLinkToken } from '@/server/services/links'
import { recordVisit } from '@/server/services/visits'

const body = z.object({
  slug: z.string().max(100),
  via: z.enum(['email', 'flyer', 'link']),
  token: z.string().max(200).nullable(),
  code: z.string().max(40).nullable(),
})

/** Called by the page after it loads, so link scanners that only fetch the page are not counted. */
export async function POST(request: Request) {
  const input = body.safeParse(await request.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400 })
  const { slug, via, token, code } = input.data
  const deal = db.select().from(schema.deal).where(eq(schema.deal.slug, slug)).get()
  if (!deal) return new Response(null, { status: 404 })

  const jar = await cookies()
  const visitorId = jar.get('visitor')?.value ?? crypto.randomUUID()
  jar.set('visitor', visitorId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.appUrl.startsWith('https'),
    maxAge: 180 * 86_400,
    path: '/',
  })
  const homeownerId = readLinkToken(env.authSecret, deal.id, token)
  // Someone we know is one visitor on every device. Everyone else is counted by cookie.
  recordVisit(db, {
    dealId: deal.id,
    channel: via === 'email' && !homeownerId ? 'link' : via,
    visitorId: homeownerId ? `homeowner:${homeownerId}` : visitorId,
    homeownerId,
    flyerCode: code,
  })
  return new Response(null, { status: 204 })
}
