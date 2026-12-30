import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { nextCookies } from 'better-auth/next-js'
import { eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { db, schema } from './db'
import { env } from './env'

export const auth = betterAuth({
  baseURL: env.appUrl,
  secret: env.authSecret,
  trustedOrigins: [env.appUrl, 'http://localhost:3000'],
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  // `input: false` means nobody can pick their own role through the sign-up API.
  user: { additionalFields: { role: { type: 'string', input: false, defaultValue: 'homeowner' } } },
  telemetry: { enabled: false },
  plugins: [nextCookies()],
})

export const currentUser = cache(
  async () => (await auth.api.getSession({ headers: await headers() }))?.user ?? null,
)

/** The signed-in owner's business. Every business page and action starts here. */
export const requireBusiness = cache(async () => {
  const user = await currentUser()
  if (!user) redirect('/sign-in')
  const shop = db.select().from(schema.business).where(eq(schema.business.ownerId, user.id)).get()
  if (!shop) redirect(user.role === 'business' ? '/start' : '/home')
  return shop
})

/** The signed-in homeowner. Every homeowner page and action starts here. */
export const requireHomeowner = cache(async () => {
  const user = await currentUser()
  if (!user) redirect('/sign-in')
  const person = db.select().from(schema.homeowner).where(eq(schema.homeowner.userId, user.id)).get()
  if (!person) redirect(user.role === 'business' ? '/business' : '/signup')
  return person
})
