'use client'

import { useState } from 'react'
import { Button } from '@/components/button'
import { money, plural } from '@/components/format'
import { StreetStrip } from '@/components/street-strip'
import type { PriceLevel } from '@/domain/pricing'

/** The story in order: a crew has one job on the street, then neighbors join. */
export function ExampleBlock({ prices }: { prices: PriceLevel[] }) {
  const [homes, setHomes] = useState(1)
  const full = homes === prices.length
  const level = prices[homes - 1]!
  const next = prices.find((p) => p.homes > homes && p.priceCents < level.priceCents)
  return (
    <section aria-labelledby="example">
      <StreetStrip prices={prices} homesJoined={homes} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-[52ch]">
          <h2 id="example" className="text-xl">
            Example: gutter cleaning, 55 minutes of driving
          </h2>
          <p aria-live="polite" className="mt-1 text-slate">
            {homes === 1
              ? `The crew has one job on this street, at ${money(level.priceCents)}. Add a neighbor and both homes pay ${money(next!.priceCents)}.`
              : `${plural(homes, 'home')} in one trip save ${Math.round(level.savedMinutes)} minutes of driving. Everyone pays ${money(level.priceCents)}.${next ? ` At ${next.homes} homes it drops to ${money(next.priceCents)}.` : ''}`}
          </p>
        </div>
        <Button onClick={() => setHomes(full ? 1 : homes + 1)}>
          {full ? 'Start over' : 'Add a neighbor'}
        </Button>
      </div>
    </section>
  )
}
