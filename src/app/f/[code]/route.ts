import { eq } from 'drizzle-orm'
import { db, schema } from '@/server/db'

/** The short address behind each flyer's QR code. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const found = db
    .select({ slug: schema.deal.slug })
    .from(schema.flyerBatch)
    .innerJoin(schema.deal, eq(schema.deal.id, schema.flyerBatch.dealId))
    .where(eq(schema.flyerBatch.code, code))
    .get()
  // A relative redirect keeps whatever host the phone used.
  return new Response(null, {
    status: 307,
    headers: { Location: found ? `/d/${found.slug}?via=flyer&c=${encodeURIComponent(code)}` : '/' },
  })
}
