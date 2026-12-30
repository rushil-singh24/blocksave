import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Button } from '@/components/button'
import { SiteHeader } from '@/components/site-header'
import { currentUser } from '@/server/auth'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'
import { signOutToStartAction } from './actions'
import { StartForm } from './form'

export const metadata: Metadata = { title: 'Set up your shop' }

export default async function StartPage() {
  const user = await currentUser()
  const isOwner = user?.role === 'business'
  if (
    isOwner &&
    db
      .select({ id: schema.business.id })
      .from(schema.business)
      .where(eq(schema.business.ownerId, user.id))
      .get()
  )
    redirect('/business')

  return (
    <>
      <SiteHeader tagline links={user ? [] : [{ href: '/sign-in', label: 'Sign in' }]} />
      <main id="main" className="mx-auto max-w-3xl px-5 pb-12 sm:px-8">
        <h1 className="mt-4 text-2xl sm:text-3xl">Set up your shop</h1>
        {user && !isOwner ? (
          <div className="mt-6 space-y-5 border-t-2 border-asphalt pt-5">
            <p className="max-w-[60ch]">
              You are signed in as {user.email}, which is a homeowner account. A shop needs its own account,
              so please use a separate email.
            </p>
            <form action={signOutToStartAction} className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <Button look="main" type="submit">
                Sign out and set up a shop
              </Button>
              <Link
                href="/home"
                className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
              >
                Back to your home page
              </Link>
            </form>
          </div>
        ) : (
          <>
            <p className="mt-3 mb-8 max-w-[60ch] text-lg text-slate">
              It takes about two minutes. Then you see which neighborhoods are worth a trip.
            </p>
            <StartForm needsAccount={!user} canFill={env.hasDemoTools} />
          </>
        )}
      </main>
    </>
  )
}
