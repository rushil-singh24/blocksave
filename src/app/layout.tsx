import type { Metadata, Viewport } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import type { ReactNode } from 'react'
import '@fontsource-variable/overpass'
import '@fontsource-variable/public-sans'
import { Tour } from '@/components/tour'
import { env } from '@/server/env'
import { tryAsAction } from './sign-in/actions'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'BlockSave: the more neighbors, the more you save', template: '%s | BlockSave' },
  description: 'Get a better price when a crew is already on your street.',
}

export const viewport: Viewport = { themeColor: '#00603f' }

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The badge must show the mode the app runs in, not the mode it was built in.
  await connection()
  return (
    <html lang="en">
      <body className="pb-16">
        <a
          href="#main"
          className="sr-only font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-control focus:bg-paper focus:px-4 focus:py-3"
        >
          Skip to content
        </a>
        {children}
        {env.mode === 'demo' && env.hasDemoTools && <Tour tryAs={tryAsAction} />}
        <footer className="fixed inset-x-0 bottom-0 z-50 bg-asphalt px-5 py-2 text-center text-sm text-paper print:hidden">
          {env.mode === 'live' ? (
            <>
              Connected to Klaviyo
              <span className="max-sm:hidden">
                : demo people are simulated, and only approved addresses can get email
              </span>
              .{' '}
              <Link href="/outbox" className="font-semibold underline underline-offset-2">
                See messages
              </Link>
            </>
          ) : (
            <>
              Demo mode
              <span className="max-sm:hidden">
                : people and messages are simulated
                {env.publicDemo && '. Use made-up details. Your copy is erased after two idle hours'}
              </span>
              .{' '}
              <Link href="/outbox" className="font-semibold underline underline-offset-2">
                See simulated messages
              </Link>
            </>
          )}
        </footer>
      </body>
    </html>
  )
}
