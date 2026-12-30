import { desc, eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { DealStateLabel } from '@/components/deal-state'
import { money, plural } from '@/components/format'
import { showDate } from '@/domain/dates'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { activeJoins, areasOf, currentPrice, pricesFor } from '@/server/services/deals'

export const metadata: Metadata = { title: 'Your blocks' }

export default async function DealsPage() {
  const shop = await requireBusiness()
  const deals = db
    .select({ deal: schema.deal, label: schema.area.label })
    .from(schema.deal)
    .innerJoin(schema.area, eq(schema.area.id, schema.deal.areaId))
    .where(eq(schema.deal.businessId, shop.id))
    .orderBy(desc(schema.deal.serviceDate))
    .all()
    .map((row) => ({ ...row, nearby: areasOf(db, row.deal).length - 1 }))
  return (
    <>
      <h1 className="py-6 text-2xl sm:text-3xl">Your blocks</h1>
      <ul className="border-t-2 border-asphalt">
        {deals.length === 0 && (
          <li className="py-6">
            No blocks yet.{' '}
            <Link href="/business" className="font-semibold text-sign underline">
              Go to your calendar
            </Link>{' '}
            to open your first.
          </li>
        )}
        {deals.map(({ deal, label, nearby }) => (
          <li
            key={deal.id}
            className="grid gap-x-6 gap-y-1 border-b border-curb py-4 sm:grid-cols-[1fr_auto_10rem] sm:items-center"
          >
            <div>
              <Link
                href={`/business/deals/${deal.id}`}
                className="font-sign text-lg font-bold text-sign underline-offset-4 hover:underline"
              >
                {label}
              </Link>
              <p className="text-slate">
                {showDate(deal.serviceDate)}
                {nearby > 0 && `, with ${plural(nearby, 'nearby neighborhood')}`}
              </p>
            </div>
            <p className="tabular-nums">
              {activeJoins(db, deal.id).length} of {deal.maxHomes} homes at{' '}
              {money(currentPrice(pricesFor(db, deal.id), deal.peakHomes))}
            </p>
            <p className="sm:text-right">
              <DealStateLabel state={deal.state} />
            </p>
          </li>
        ))}
      </ul>
    </>
  )
}
