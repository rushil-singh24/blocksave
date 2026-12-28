'use server'

import { revalidatePath } from 'next/cache'
import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { site, tick } from '@/server/runtime'
import { completeDeal } from '@/server/services/results'

const servedInput = z.object({ dealId: z.string().min(1), joinIds: z.array(z.string()).max(12) })

const PROBLEM = {
  not_ready: 'This block cannot be finished yet. Come back on the work day.',
  nobody: 'Tick at least one home that was served.',
} as const

export async function completeAction(_: string | null, form: FormData): Promise<string | null> {
  const shop = await requireBusiness()
  const input = servedInput.safeParse({ dealId: form.get('dealId'), joinIds: form.getAll('joinId') })
  if (!input.success) return PROBLEM.nobody
  const result = completeDeal(db, site, shop.id, input.data.dealId, input.data.joinIds)
  if (!result.ok) {
    if (result.reason === 'not_found') notFound()
    return PROBLEM[result.reason]
  }
  await tick()
  revalidatePath('/business', 'layout')
  redirect(`/business/deals/${input.data.dealId}/results`)
}
