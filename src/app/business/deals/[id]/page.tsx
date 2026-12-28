import { and, count, eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { BlockNav } from '@/components/block-nav'
import { Button } from '@/components/button'
import { DealStateLabel } from '@/components/deal-state'
import { plural } from '@/components/format'
import { StreetStrip } from '@/components/street-strip'
import { PRIVACY_FLOOR } from '@/domain/config'
import { showDate, showTime } from '@/domain/dates'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { site } from '@/server/runtime'
import { activeJoins, dealUrl, pricesFor } from '@/server/services/deals'
import { advanceAction, remindAction, simulateAction } from '../../actions'
import { BlockMap, KeepFresh } from './live'

export const metadata: Metadata = { title: 'Block' }

const CAME_FROM = { email: 'Email alert', flyer: 'Flyer', link: 'Shared link', customer: 'Your customer' } as const

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const shop = await requireBusiness()
  const deal = db.select().from(schema.deal).where(and(eq(schema.deal.id, (await params).id), eq(schema.deal.businessId, shop.id))).get()
  if (!deal) notFound()
  const place = db.select().from(schema.area).where(eq(schema.area.id, deal.areaId)).get()!
  const joins = activeJoins(db, deal.id)
  const alerts = db.select({ n: count() }).from(schema.dealAlert).where(eq(schema.dealAlert.dealId, deal.id)).get()!.n
  const flyer = db.select().from(schema.flyerBatch).where(eq(schema.flyerBatch.dealId, deal.id)).get()
  const url = dealUrl(site, deal)

  return (
    <div className="py-6">
      {deal.state === 'open' && <KeepFresh />}
      <BlockNav dealId={deal.id} current="" />
      <DealStateLabel state={deal.state} />
      <h1 className="mt-2 text-2xl sm:text-3xl">{place.label}</h1>
      <p className="mt-2 text-slate">{showDate(deal.serviceDate)}, {showTime(deal.windowStart)} to {showTime(deal.windowEnd)}. {alerts > 0 && alerts < PRIVACY_FLOOR ? 'Fewer than 5 people' : plural(alerts, 'person', 'people')} alerted.</p>
      <div className="mt-8"><StreetStrip prices={pricesFor(db, deal.id)} homesJoined={joins.length} peakHomes={deal.peakHomes} /></div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1.5fr_1fr]">
        <section>
          <h2 className="text-xl">Homes on this block</h2>
          <ul className="mt-3 border-t-2 border-asphalt">
            {joins.length === 0 && <li className="py-4">Nobody has joined yet. You will see each address here when they do.</li>}
            {joins.map((j, i) => <li key={j.id} className="grid grid-cols-[2.25rem_1fr_auto] gap-x-2 border-b border-curb py-3"><span className="font-sign text-xl leading-tight font-black tabular-nums text-sign">{i + 1}</span><span><strong>{j.name}</strong><br />{j.address}</span><span className="text-slate">{CAME_FROM[j.channel]}</span></li>)}
          </ul>
        </section>
        <section className="space-y-6">
          <BlockMap label={`Map of homes on this block in ${place.label}`} className="h-80" areas={[{ id: place.id, label: place.label, center: place, boundary: place.boundary, shade: 2 }]}
            pins={joins.map((j, i) => ({ id: j.id, lat: j.lat, lon: j.lon, text: String(i + 1), label: j.address }))} />
          <div>
            <h2 className="text-xl">Share it</h2>
            <p className="mt-2 break-words"><Link href={url} className="text-sign underline">{url}</Link></p>
            {flyer && <p className="mt-2 break-words text-slate">Flyer link: <Link prefetch={false} href={`${site.appUrl}/f/${flyer.code}`} className="text-sign underline">{`${site.appUrl}/f/${flyer.code}`}</Link></p>}
          </div>
          {deal.isSimulated && deal.state === 'open' && (
            <form className="border-t-2 border-curb pt-5">
              <input type="hidden" name="dealId" value={deal.id} />
              <h2 className="text-xl">Demo controls</h2>
              <p className="mt-1 mb-4 text-slate">Stand in for real neighbors and real waiting.</p>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" formAction={simulateAction}>Simulate neighbors</Button>
                <Button type="submit" formAction={remindAction}>Send reminders now</Button>
                <Button type="submit" formAction={advanceAction}>Advance to cutoff</Button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  )
}
