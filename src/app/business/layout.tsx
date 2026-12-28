import type { ReactNode } from 'react'
import { SiteHeader } from '@/components/site-header'
import { requireBusiness } from '@/server/auth'

export default async function BusinessLayout({ children }: { children: ReactNode }) {
  await requireBusiness()
  return (
    <>
      <SiteHeader home="/business" links={[{ href: '/business', label: 'Neighborhoods' }, { href: '/business/deals', label: 'Your blocks' }, { href: '/business/settings', label: 'Shop settings' }]} signOut />
      <main className="mx-auto max-w-6xl px-5 pb-12 sm:px-8">{children}</main>
    </>
  )
}
