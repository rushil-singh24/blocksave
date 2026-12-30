import type { ReactNode } from 'react'
import { SiteHeader } from '@/components/site-header'
import { requireHomeowner } from '@/server/auth'

export default async function HomeLayout({ children }: { children: ReactNode }) {
  await requireHomeowner()
  return (
    <>
      <SiteHeader
        home="/home"
        links={[
          { href: '/home', label: 'Your street' },
          { href: '/home/preferences', label: 'Email preferences' },
        ]}
        signOut
      />
      <main id="main" className="mx-auto max-w-4xl px-5 pb-12 sm:px-8">
        {children}
      </main>
    </>
  )
}
