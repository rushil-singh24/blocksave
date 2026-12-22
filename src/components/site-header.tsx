import Link from 'next/link'
import { Logo } from './logo'

export interface NavLink {
  href: string
  label: string
}

export function SiteHeader({ home = '/', links = [], tagline = false }: { home?: string; links?: NavLink[]; tagline?: boolean }) {
  return (
    <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-5 sm:px-8">
      <Link href={home} aria-label="BlockSave home"><Logo tagline={tagline} /></Link>
      {links.length > 0 && (
        <nav className="flex flex-wrap gap-x-5">
          {links.map((l) => <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center font-semibold text-sign underline-offset-4 hover:underline">{l.label}</Link>)}
        </nav>
      )}
    </header>
  )
}
