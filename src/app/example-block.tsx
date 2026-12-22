'use client'

import { useState } from 'react'
import { Button } from '@/components/button'
import { money, plural } from '@/components/format'
import { StreetStrip } from '@/components/street-strip'
import type { PriceLevel } from '@/domain/pricing'

export function ExampleBlock({ prices }: { prices: PriceLevel[] }) {
  const [homes, setHomes] = useState(1)
  const full = homes === prices.length
  const level = prices[homes - 1]!
  return (
    <section aria-labelledby="example">
      <StreetStrip prices={prices} homesJoined={homes} />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-[46ch]">
          <h2 id="example" className="text-xl">Example: gutter cleaning, 50 minutes of driving</h2>
          <p aria-live="polite" className="mt-1 text-slate">
            {homes === 1
              ? `One home pays the full ${money(level.priceCents)}, because the crew drives out for that home alone.`
              : `${plural(homes, 'home')} in one trip save ${Math.round(level.savedMinutes)} minutes of driving. Everyone pays ${money(level.priceCents)}.`}
          </p>
        </div>
        <Button onClick={() => setHomes(full ? 1 : homes + 1)}>{full ? 'Start over' : 'Add a neighbor'}</Button>
      </div>
    </section>
  )
}
