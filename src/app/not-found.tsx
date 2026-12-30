import type { Metadata } from 'next'
import Link from 'next/link'
import { buttonClass } from '@/components/button'
import { SiteHeader } from '@/components/site-header'

export const metadata: Metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <>
      <SiteHeader tagline />
      <main id="main" className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <h1 className="text-3xl">We could not find that page</h1>
        <p className="mt-3 max-w-[56ch] text-slate">
          The link may be old or mistyped. If it was for a block, the business may have started over.
        </p>
        <Link href="/" className={`mt-6 ${buttonClass('main')}`}>
          Go to the home page
        </Link>
      </main>
    </>
  )
}
