'use server'

import { and, eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { localTime } from '@/domain/dates'
import { requireBusiness } from '@/server/auth'
import { db, schema } from '@/server/db'
import { simulateNeighbors } from '@/server/demo/simulate'
import { gateway, routing, site, tick } from '@/server/runtime'
import { isRateLimited } from '@/server/rate-limit'
import { closeDueDeals, CUTOFF_TIME, DealProblem, publishDeal } from '@/server/services/deals'
import { nearbyAreas } from '@/server/services/insights'
import { addJob, jobInput, removeJob } from '@/server/services/jobs'
import { locate, type Place } from '@/server/services/places'
import { remindLookers } from '@/server/services/reminders'
import { syncEngagement } from '@/server/services/sync'
import { readDealForm } from './deals/new/read-form'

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

type Errors = Partial<Record<string, string[]>>
export type FormState = { message?: string; errors?: Errors } | null

export async function addJobAction(_: FormState, form: FormData): Promise<FormState> {
  const shop = await requireBusiness()
  if (isRateLimited(`job:${shop.id}`, 30, 10 * 60_000))
    return { message: 'Too many jobs at once. Wait a few minutes, then try again.' }
  const input = jobInput.safeParse(Object.fromEntries(form))
  if (!input.success) return { errors: z.flattenError(input.error).fieldErrors }
  let place: Place | null
  try {
    place = await locate(db, input.data.address)
  } catch {
    return { message: 'Address lookup is not responding, so the job was not added. Try again in a minute.' }
  }
  if (!place) return { errors: { address: ['We could not find that address. Include the city and ZIP.'] } }
  const job = addJob(db, shop, input.data, place)
  revalidatePath('/business')
  redirect(`/business?date=${job.serviceDate}&job=${job.id}`)
}

export async function removeJobAction(form: FormData) {
  const shop = await requireBusiness()
  removeJob(db, shop.id, String(form.get('jobId')))
  revalidatePath('/business')
}

export async function publishAction(_: FormState, form: FormData): Promise<FormState> {
  const shop = await requireBusiness()
  const input = readDealForm(form)
  if (!input.ok) return { errors: input.errors }
  const { areaId, extraAreaIds = [], cutoffDate } = input.data
  if (localTime(cutoffDate, CUTOFF_TIME) <= new Date())
    return { errors: { cutoffDate: ['8 PM that day has already passed'] } }
  const main = db.select().from(schema.area).where(eq(schema.area.id, areaId)).get()
  const close = new Set(main && nearbyAreas(db, shop, main).map((a) => a.id))
  if (!extraAreaIds.every((id) => close.has(id)))
    return {
      errors: { extraAreaIds: ['One of those neighborhoods is too far from the main one. Choose again.'] },
    }

  let dealId: string
  try {
    dealId = (await publishDeal(db, routing, site, shop, input.data)).id
  } catch (error) {
    if (error instanceof DealProblem) return { message: error.message }
    throw error
  }
  await tick()
  redirect(`/business/deals/${dealId}`)
}

/** The deal, only if this business owns it. */
async function ownDeal(form: FormData) {
  const shop = await requireBusiness()
  return db
    .select()
    .from(schema.deal)
    .where(and(eq(schema.deal.id, String(form.get('dealId'))), eq(schema.deal.businessId, shop.id)))
    .get()
}

export async function simulateAction(form: FormData) {
  const deal = await ownDeal(form)
  if (!deal?.isSimulated) return
  await simulateNeighbors(db, gateway, site, deal.id)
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
