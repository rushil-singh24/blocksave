import Link from 'next/link'
import { signOutAction } from '@/app/sign-in/actions'
import { Logo } from './logo'

export interface NavLink {
  href: string
  label: string
}

export function SiteHeader({
  home = '/',
  links = [],
  tagline = false,
  signOut = false,
}: {
  home?: string
  links?: NavLink[]
  tagline?: boolean
  signOut?: boolean
}) {
  return (
    <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-5 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href={home} aria-label="BlockSave home">
          <Logo />
        </Link>
        {tagline && <p className="text-sm text-slate">The more neighbors, the more you save.</p>}
      </div>
      {(links.length > 0 || signOut) && (
        <nav className="flex flex-wrap gap-x-5">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="inline-flex min-h-11 items-center font-semibold text-sign underline-offset-4 hover:underline"
            >
              {l.label}
            </Link>
          ))}
          {signOut && (
            <form action={signOutAction}>
              <button
                type="submit"
                className="min-h-11 cursor-pointer font-semibold text-sign underline-offset-4 hover:underline"
              >
                Sign out
              </button>
            </form>
          )}
        </nav>
      )}
    </header>
  )
}
