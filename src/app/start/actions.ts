'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { FieldErrors } from '@/components/shop-fields'
import { auth, currentUser } from '@/server/auth'
import { db } from '@/server/db'
import { isRateLimited } from '@/server/rate-limit'
import {
  addShop,
  createOwnerWithShop,
  ensureAreas,
  ownerInput,
  shopInput,
} from '@/server/services/businesses'
import type { Business } from '@/server/services/insights'
import { locate, type Place } from '@/server/services/places'

export type StartState = { message: string; errors?: FieldErrors } | null

const CHECK = 'Check the marked fields.'

export async function startAction(_: StartState, form: FormData): Promise<StartState> {
  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0] ?? 'local'
  if (isRateLimited(`start:${ip}`, 15, 10 * 60_000))
    return { message: 'Too many tries. Wait a few minutes, then try again.' }
  const user = await currentUser()
  if (user && user.role !== 'business')
    return { message: 'You are signed in as a homeowner. Sign out first, then use a separate email.' }

  const fields = Object.fromEntries(form)
  const owner = user ? null : ownerInput.safeParse(fields)
  const shop = shopInput.safeParse(fields)
  if (!shop.success || (owner && !owner.success)) {
    return {
      message: CHECK,
      errors: {
        ...(owner?.error && z.flattenError(owner.error).fieldErrors),
        ...(shop.error && z.flattenError(shop.error).fieldErrors),
      },
    }
  }

  // Everything that can fail on a network happens before the first write.
  let place: Place | null
  try {
    place = await locate(db, shop.data.address)
  } catch {
    return {
      message:
        'Address lookup is not responding, so nothing was saved. Your details are still here. Try again in a minute.',
    }
  }
  if (!place)
    return {
      message: CHECK,
      errors: { address: ['We could not find that address. Include the city and ZIP.'] },
    }

  let created: Business
  if (owner?.data) {
    const result = await createOwnerWithShop(db, owner.data, shop.data, place)
    if (result === 'email_taken')
      return {
        message: CHECK,
        errors: { email: ['That email already has an account. Sign in, or use another email.'] },
      }
    created = result
    const { email, password } = owner.data
    const isSignedIn = await auth.api.signInEmail({ body: { email, password } }).then(
      () => true,
      () => false,
    )
    if (!isSignedIn) redirect('/sign-in')
  } else {
    const result = addShop(db, user!.id, shop.data, place)
    if (result === 'not_business') return { message: 'This account cannot have a shop.' }
    created = result
  }

  const lookup = await ensureAreas(db, created)
  redirect(lookup === 'ready' ? '/business' : `/business?areas=${lookup}`)
}

export async function signOutToStartAction() {
  await auth.api.signOut({ headers: await headers() })
  redirect('/start')
}
