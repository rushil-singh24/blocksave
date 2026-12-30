'use server'

import { hashPassword } from 'better-auth/crypto'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { auth, currentUser } from '@/server/auth'
import { db } from '@/server/db'
import { isRateLimited } from '@/server/rate-limit'
import { tick } from '@/server/runtime'
import { createHomeowner, homeInput, SERVICE_SLUGS, signupInput } from '@/server/services/homeowners'
import { locate, type Place } from '@/server/services/places'

export type SignupState = {
  message: string
  errors?: Partial<Record<string, string[]>>
  values: { name: string; email: string; address: string; services: string[]; wantsAlerts: boolean }
} | null

export async function signupAction(_: SignupState, form: FormData): Promise<SignupState> {
  const text = (name: string) => String(form.get(name) ?? '')
  const values = {
    name: text('name'),
    email: text('email'),
    address: text('address'),
    services: SERVICE_SLUGS.filter((s) => form.has(s)),
    wantsAlerts: form.has('wantsAlerts'),
  }
  const problem = (message: string, errors?: Partial<Record<string, string[]>>): SignupState => ({
    message,
    errors,
    values,
  })

  const ip = (await headers()).get('x-forwarded-for')?.split(',')[0] ?? 'local'
  if (isRateLimited(`signup:${ip}`, 10, 10 * 60_000))
    return problem('Too many tries. Wait a few minutes, then try again.')

  // Someone can be signed in without a home, if an account was made without this form.
  const user = await currentUser()
  const input = user
    ? homeInput.safeParse(values)
    : signupInput.safeParse({ ...values, password: text('password') })
  if (!input.success) return problem('Check the marked fields.', z.flattenError(input.error).fieldErrors)

  let place: Place | null
  try {
    place = await locate(db, input.data.address)
  } catch {
    return problem('Address lookup is not responding. Your details are still here, so try again in a minute.')
  }
  if (!place)
    return problem('Check the marked fields.', {
      address: ['We could not find that address. Include the city and zip code.'],
    })

  const email = user?.email ?? values.email.toLowerCase()
  const password = text('password')
  const result = createHomeowner(
    db,
    { ...input.data, email, place },
    user ? { userId: user.id } : { passwordHash: await hashPassword(password) },
  )
  // The same words whether it is an account or a past join, so this says little about who uses BlockSave.
  if (!result.ok)
    return problem(
      'We cannot set up an account with that email. If you already have one, sign in. If you have used this email to join a block, the links in our emails still work.',
    )

  void tick().catch(() => undefined)
  if (!user) {
    try {
      await auth.api.signInEmail({ body: { email, password } })
    } catch {
      redirect('/sign-in') // The account is complete, so signing in by hand works.
    }
  }
  redirect('/home?welcome=1')
}
