import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { SiteHeader } from '@/components/site-header'
import { currentUser } from '@/server/auth'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { ALERT_CONSENT } from '@/server/services/joins'
import { SignupForm } from './form'

export const metadata: Metadata = { title: 'Get alerts for your street' }

export default async function SignupPage() {
  const user = await currentUser()
  if (user?.role === 'business') redirect('/business')
  if (
    user &&
    db
      .select({ id: schema.homeowner.id })
      .from(schema.homeowner)
      .where(eq(schema.homeowner.userId, user.id))
      .get()
  )
    redirect('/home')
  return (
    <>
      <SiteHeader tagline signOut={user !== null} />
      <main id="main" className="mx-auto max-w-2xl px-5 pb-12 sm:px-8">
        <h1 className="mt-4 text-2xl sm:text-3xl">Get alerts for your street</h1>
        <p className="mt-3 text-lg">
          Tell us where you live and what you need done. When a crew plans a day in your neighborhood, you can
          join and share the savings.
        </p>
        <p className="mt-2 mb-8 text-slate">
          {user ? (
            <>You are signed in as {user.email}. Add your home to finish.</>
          ) : (
            <>
              Already have an account?{' '}
              <Link href="/sign-in" className="font-semibold text-sign underline underline-offset-4">
                Sign in
              </Link>
            </>
          )}
        </p>
        <SignupForm
          hasAccount={user !== null}
          name={user?.name}
          alertsText={ALERT_CONSENT.text}
          canFill={env.hasDemoTools}
        />
      </main>
    </>
  )
}
