'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireHomeowner } from '@/server/auth'
import { db } from '@/server/db'
import { isRateLimited } from '@/server/rate-limit'
import { tick } from '@/server/runtime'
import { canConfirmWithoutInbox } from '@/server/demo/confirm'
import { confirmEmails } from '@/server/services/consent'
import {
  leaveBlock,
  pauseAlerts,
  pauseInput,
  SERVICE_SLUGS,
  servicesInput,
  setServices,
  startAlerts,
  stopAlerts,
} from '@/server/services/homeowners'

export async function leaveAction(form: FormData) {
  const person = await requireHomeowner()
  leaveBlock(db, person.id, String(form.get('joinId')))
  revalidatePath('/home')
}

export type ServicesState = { saved: true } | { saved: false; message: string; chosen: string[] } | null

export async function servicesAction(_: ServicesState, form: FormData): Promise<ServicesState> {
  const person = await requireHomeowner()
  const input = servicesInput.safeParse(SERVICE_SLUGS.filter((s) => form.has(s)))
  if (!input.success)
    return {
      saved: false,
      message: z.flattenError(input.error).formErrors[0] ?? 'Choose at least one service',
      chosen: [],
    }
  setServices(db, person.id, input.data)
  revalidatePath('/home', 'layout')
  return { saved: true }
}

export async function pauseAction(form: FormData) {
  const person = await requireHomeowner()
  const days = pauseInput.safeParse(form.get('days'))
  if (days.success) pauseAlerts(db, person.id, days.data)
  revalidatePath('/home', 'layout')
}

export async function resumeAction() {
  pauseAlerts(db, (await requireHomeowner()).id, null)
  revalidatePath('/home', 'layout')
}

export async function confirmAction() {
  const person = await requireHomeowner()
  if (canConfirmWithoutInbox(person)) confirmEmails(db, person.id)
  revalidatePath('/home', 'layout')
}

/** Never rate-limited: stopping must always work. */
export async function stopAction() {
  stopAlerts(db, (await requireHomeowner()).id)
  void tick().catch(() => undefined)
  revalidatePath('/home', 'layout')
}

export async function startAction(_: string | null, form: FormData): Promise<string | null> {
  const person = await requireHomeowner()
  if (!form.has('wantsAlerts')) return 'Tick the box to turn alerts on.'
  if (isRateLimited(`alerts-on:${person.id}`, 5, 10 * 60_000))
    return 'Too many changes. Wait a few minutes, then try again.'
  startAlerts(db, person.id)
  void tick().catch(() => undefined)
  revalidatePath('/home', 'layout')
  return null
}
