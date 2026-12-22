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
      <body>{children}</body>
    </html>
  )
}
