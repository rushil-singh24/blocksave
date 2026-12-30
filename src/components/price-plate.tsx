import { money } from './format'

/** The amber plate. Used only for a live price. */
export function PricePlate({ cents, size = 'md' }: { cents: number; size?: 'md' | 'lg' }) {
  const scale = size === 'lg' ? 'px-4 pt-3 pb-1.5 text-4xl' : 'px-2 pt-1.5 pb-0.5 text-xl'
  return (
    <span
      className={`inline-block rounded-sign bg-amber font-sign leading-none font-black tabular-nums text-asphalt ${scale}`}
    >
      {money(cents)}
    </span>
  )
}
