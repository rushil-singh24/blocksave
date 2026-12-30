import { and, eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SiteHeader } from '@/components/site-header'
import { previewEmail } from '@/integrations/klaviyo/emails'
import { currentUser } from '@/server/auth'
import { db, schema } from '@/server/db'
import { env } from '@/server/env'

export const metadata: Metadata = { title: 'Email preview' }

/** The email a simulated person would get. The layout is the same one stored in Klaviyo. */
export default async function EmailPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  if (!env.hasDemoTools) notFound()
  const user = await currentUser()
  const row = db
    .select({
      event: schema.outbox,
      person: { name: schema.homeowner.name, userId: schema.homeowner.userId },
    })
    .from(schema.outbox)
    .innerJoin(schema.homeowner, eq(schema.homeowner.id, schema.outbox.homeownerId))
    .where(
      and(
        eq(schema.outbox.id, decodeURIComponent((await params).id)),
        eq(schema.homeowner.isSimulated, true),
      ),
    )
    .get()
  const mail = row && previewEmail(row.event.metric, row.event.properties)
  if (!mail || (user?.role === 'homeowner' && row.person.userId !== user.id)) notFound()

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-3xl px-5 pb-12 sm:px-8">
        <p className="pt-6">
          <Link href="/outbox" className="font-semibold text-sign underline underline-offset-4">
            Back to messages
          </Link>
        </p>
        <h1 className="pt-3 text-2xl">{mail.subject}</h1>
        <p className="pt-1 pb-5 text-slate">
          To {row.person.name}. This is a preview, and it was not emailed.
        </p>
        <iframe
          title="Email preview"
          srcDoc={mail.html}
          sandbox="allow-top-navigation-by-user-activation"
          className="h-[54rem] w-full sm:h-[46rem] border-2 border-curb bg-fog"
        />
      </main>
    </>
  )
}
