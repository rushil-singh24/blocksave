import type { Metadata } from 'next'
import { Button } from '@/components/button'
import { SiteHeader } from '@/components/site-header'
import { env } from '@/server/env'
import { tryAsAction } from './actions'
import { SignInForm } from './form'

export const metadata: Metadata = { title: 'Sign in' }

/** Read the address at request time, not when the app was built. */
export const dynamic = 'force-dynamic'

export default function SignInPage() {
  return (
    <>
      <SiteHeader tagline />
      <main id="main" className="mx-auto grid max-w-6xl gap-12 px-5 py-8 sm:px-8 md:grid-cols-2">
        {env.hasDemoTools && (
          <section>
            <h1 className="text-2xl">Try the demo</h1>
            <form action={tryAsAction} className="mt-6 space-y-6">
              <div>
                <p className="mb-2 max-w-[44ch]">
                  Maria runs a small gutter-cleaning crew. She needs to decide where to work next.
                </p>
                <Button look="main" type="submit" name="who" value="maria">
                  Try as Maria
                </Button>
              </div>
              <div>
                <p className="mb-2 max-w-[44ch]">Dev lives on Sherbrook Street and signed up for alerts.</p>
                <Button type="submit" name="who" value="dev">
                  Try as Dev
                </Button>
              </div>
            </form>
          </section>
        )}
        <section>
          <h2 className="mb-6 text-2xl">Sign in</h2>
          <SignInForm />
        </section>
      </main>
    </>
  )
}
