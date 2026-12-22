import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@fontsource-variable/overpass'
import '@fontsource-variable/public-sans'
import './globals.css'

export const metadata: Metadata = {
  title: { default: 'BlockSave: the more neighbors, the more you save', template: '%s | BlockSave' },
  description: 'Get a better price when a crew is already on your street.',
}

export const viewport: Viewport = { themeColor: '#00603f' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="pb-16">
        {children}
        <p className="fixed inset-x-0 bottom-0 z-50 bg-asphalt px-5 py-2 text-center text-sm text-paper print:hidden">
          Demo mode<span className="max-sm:hidden">: people and messages are simulated</span>. <a href="/outbox" className="font-semibold underline underline-offset-2">See simulated messages</a>
        </p>
      </body>
    </html>
  )
}
