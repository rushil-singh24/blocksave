import Link from 'next/link'

const TABS = [
  ['', 'Block'],
  ['/flyer', 'Flyer'],
  ['/route', 'Route'],
  ['/results', 'Results'],
] as const

/** Moves between the four screens of one block. */
export function BlockNav({ dealId, current }: { dealId: string; current: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label="This block" className="mb-6 flex flex-wrap gap-x-6 border-b border-control print:hidden">
      {TABS.map(([path, label]) => (
        <Link
          key={path}
          href={`/business/deals/${dealId}${path}`}
          aria-current={path === current ? 'page' : undefined}
          className="-mb-px inline-flex min-h-11 items-center border-b-4 border-transparent font-semibold text-sign underline-offset-4 hover:underline aria-[current]:border-sign aria-[current]:text-asphalt"
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
