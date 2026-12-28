'use server'

import { eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { z } from 'zod'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { isRateLimited } from '@/server/rate-limit'
import { site, tick } from '@/server/runtime'
import { joinDeal, newJoiner, type Channel, type Joiner, type JoinResult } from '@/server/services/joins'
import { readLinkToken } from '@/server/services/links'
import { locate } from '@/server/services/places'
import { flyerFor } from '@/server/services/visits'

export type JoinState =
  | { status: 'joined'; priceCents: number; homesJoined: number; willEmail: boolean }
  | { status: 'problem'; message: string; errors?: Partial<Record<string, string[]>>; values?: { name: string; email: string; address: string; wantsUpdates: boolean; wantsAlerts: boolean } }
  | null

const WHY: Record<Extract<JoinResult, { ok: false }>['reason'], string> = {
  full: 'This one just filled up. No spot was booked for you.',
  duplicate: 'This home has already joined, so there is nothing more to do.',
  closed: 'This block is closed to new homes.',
  too_far: 'That address is too far from this crew’s route for the day.',
}

export async function joinAction(_: JoinState, form: FormData): Promise<JoinState> {
  const text = (name: string) => String(form.get(name) ?? '')
  const values = { name: text('name'), email: text('email'), address: text('address'), wantsUpdates: form.has('wantsUpdates'), wantsAlerts: form.has('wantsAlerts') }
  const problem = (message: string, errors?: Partial<Record<string, string[]>>): JoinState => ({ status: 'problem', message, errors, values })

  const deal = db.select().from(schema.deal).where(eq(schema.deal.slug, text('slug'))).get()
  if (!deal) return problem(WHY.closed)
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0] ?? 'local'
  if (isRateLimited(`join:${ip}`, 15, 10 * 60_000)) return problem('Too many tries. Wait a few minutes, then try again.')

  const homeownerId = readLinkToken(env.authSecret, deal.id, text('token'))
  const channel: Channel = homeownerId ? (text('via') === 'link' ? 'link' : 'email') : flyerFor(db, deal.id, text('code')) ? 'flyer' : 'link'
  let joiner: Joiner
  if (homeownerId) {
    joiner = { homeownerId }
  } else {
    const input = newJoiner.safeParse(values)
    if (!input.success) return problem('Check the marked fields.', z.flattenError(input.error).fieldErrors)
    try {
      const place = await locate(db, input.data.address)
      if (!place) return problem('Check the marked fields.', { address: ['We could not find that address. Include the city and zip code.'] })
      joiner = { ...input.data, place }
    } catch {
      return problem('Address lookup is not responding. Your details are still here, so try again in a minute.')
    }
  }

  const result = joinDeal(db, site, deal.id, joiner, channel)
  if (!result.ok) return problem(WHY[result.reason])
  // Sending happens in the background. A messaging problem must never look like a failed join.
  void tick().catch(() => undefined)
  revalidatePath(`/d/${deal.slug}`)
  return { status: 'joined', priceCents: result.priceCents, homesJoined: result.homesJoined, willEmail: result.willEmail }
}
