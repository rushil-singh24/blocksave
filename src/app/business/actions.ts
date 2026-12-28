'use server'

import { and, eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { simulateNeighbors } from '@/server/demo/simulate'
import { gateway, routing, site, tick } from '@/server/runtime'
import { closeDueDeals, dealInput, publishDeal } from '@/server/services/deals'
import { remindLookers } from '@/server/services/reminders'
import { syncEngagement } from '@/server/services/sync'

export async function syncAction() {
  await requireBusiness()
  let failed = false
  try {
    await tick()
    await syncEngagement(db, gateway, routing)
  } catch (error) {
    console.error('Sync failed:', error instanceof Error ? error.message : error)
    failed = true
  }
  revalidatePath('/business')
  redirect(failed ? '/business?sync=failed' : '/business')
}

export type PublishState = { errors: Partial<Record<string, string[]>> } | null

export async function publishAction(_: PublishState, form: FormData): Promise<PublishState> {
  const shop = await requireBusiness()
  const input = dealInput.safeParse(Object.fromEntries(form))
  if (!input.success) return { errors: z.flattenError(input.error).fieldErrors }
  const deal = await publishDeal(db, routing, site, shop, input.data)
  await tick()
  redirect(`/business/deals/${deal.id}`)
}

/** The deal, only if this business owns it. */
async function ownDeal(form: FormData) {
  const shop = await requireBusiness()
  return db.select().from(schema.deal).where(and(eq(schema.deal.id, String(form.get('dealId'))), eq(schema.deal.businessId, shop.id))).get()
}

export async function simulateAction(form: FormData) {
  const deal = await ownDeal(form)
  if (!deal?.isSimulated) return
  simulateNeighbors(db, site, deal.id)
  await tick()
  revalidatePath(`/business/deals/${deal.id}`)
}

export async function advanceAction(form: FormData) {
  const deal = await ownDeal(form)
  if (!deal?.isSimulated || deal.state !== 'open') return
  const now = new Date()
  db.update(schema.deal).set({ cutoffAt: now }).where(eq(schema.deal.id, deal.id)).run()
  closeDueDeals(db, site, now)
  await tick()
  revalidatePath(`/business/deals/${deal.id}`)
}

export async function remindAction(form: FormData) {
  const deal = await ownDeal(form)
  if (!deal?.isSimulated || deal.state !== 'open') return
  remindLookers(db, site, deal.id, new Date())
  await tick()
  revalidatePath(`/business/deals/${deal.id}`)
}
