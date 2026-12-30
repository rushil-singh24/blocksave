'use server'

import { revalidatePath } from 'next/cache'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { handedOutInput, saveHandedOut } from '@/server/services/flyers'

export type HandedOutState = { saved: number } | { error: string; value: string } | null

export async function handedOutAction(_: HandedOutState, form: FormData): Promise<HandedOutState> {
  const shop = await requireBusiness()
  const value = String(form.get('handedOut') ?? '')
  const dealId = String(form.get('dealId')),
    areaId = String(form.get('areaId'))
  const input = handedOutInput.safeParse(value)
  if (!input.success) return { error: input.error.issues[0]!.message, value }
  if (!saveHandedOut(db, shop.id, dealId, input.data, areaId))
    return { error: 'We could not find this block.', value }
  revalidatePath(`/business/deals/${dealId}/flyer`)
  return { saved: input.data }
}
