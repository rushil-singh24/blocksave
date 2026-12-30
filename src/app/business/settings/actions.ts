'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import type { FieldErrors } from '@/components/shop-fields'
import { requireBusiness } from '@/server/auth'
import { db } from '@/server/db'
import { isRateLimited } from '@/server/rate-limit'
import { ensureAreas, isSameAddress, shopInput, updateShop } from '@/server/services/businesses'
import { locate, type Place } from '@/server/services/places'

export type SettingsState = { saved: boolean; message: string; errors?: FieldErrors } | null

const LOOKUP = {
  ready: '',
  none: ' We found no neighborhoods around that ZIP within your travel radius. Check both.',
  failed: ' We could not look up neighborhoods just now. You can try again from the Neighborhoods page.',
} as const

export async function saveShopAction(_: SettingsState, form: FormData): Promise<SettingsState> {
  const shop = await requireBusiness()
  if (isRateLimited(`settings:${shop.id}`, 20, 10 * 60_000))
    return { saved: false, message: 'Too many changes at once. Wait a few minutes, then try again.' }
  const input = shopInput.safeParse(Object.fromEntries(form))
  if (!input.success)
    return {
      saved: false,
      message: 'Check the marked fields. Nothing was saved.',
      errors: z.flattenError(input.error).fieldErrors,
    }

  let place: Place | null = null
  if (!isSameAddress(shop, input.data.address)) {
    try {
      place = await locate(db, input.data.address)
    } catch {
      return {
        saved: false,
        message: 'Address lookup is not responding, so nothing was saved. Try again in a minute.',
      }
    }
    if (!place)
      return {
        saved: false,
        message: 'Check the marked fields. Nothing was saved.',
        errors: { address: ['We could not find that address. Include the city and ZIP.'] },
      }
  }
  const lookup = await ensureAreas(db, updateShop(db, shop.ownerId, input.data, place))
  revalidatePath('/business', 'layout')
  return { saved: true, message: `Saved. Your ranking now uses these numbers.${LOOKUP[lookup]}` }
}

export async function findAreasAction() {
  const shop = await requireBusiness()
  const lookup = isRateLimited(`areas:${shop.id}`, 5, 10 * 60_000) ? 'failed' : await ensureAreas(db, shop)
  revalidatePath('/business')
  redirect(lookup === 'ready' ? '/business' : `/business?areas=${lookup}`)
}
