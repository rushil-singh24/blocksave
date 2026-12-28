'use server'

import { APIError } from 'better-auth/api'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { auth } from '@/server/auth'
import { env } from '@/server/env'
import { isLocalAddress } from '@/server/env-schema'
import { DEMO_PASSWORD, DEMO_USERS } from '@/server/demo/seed'

const credentials = z.object({ email: z.email(), password: z.string().min(1) })

async function signIn(email: string, password: string): Promise<{ role: string } | string> {
  try {
    const { user } = await auth.api.signInEmail({ body: { email, password } })
    return { role: String(user.role) }
  } catch (error) {
    if (error instanceof APIError) return 'That email and password do not match an account.'
    throw error
  }
}

export async function signInAction(_: string | null, form: FormData): Promise<string | null> {
  const input = credentials.safeParse(Object.fromEntries(form))
  if (!input.success) return 'Enter your email and password.'
  const result = await signIn(input.data.email, input.data.password)
  if (typeof result === 'string') return result
  redirect(result.role === 'business' ? '/business' : '/home')
}

export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() })
  redirect('/')
}

/** One-click demo accounts. Refused anywhere but this computer or its local network. */
export async function tryAsAction(form: FormData) {
  if (!isLocalAddress(env.appUrl)) return
  const who = form.get('who') === 'dev' ? 'dev' : 'maria'
  const result = await signIn(DEMO_USERS[who].email, DEMO_PASSWORD)
  if (typeof result === 'string') throw new Error('Demo accounts are missing. Run: pnpm db:seed')
  redirect(who === 'dev' ? '/home' : '/business')
}
