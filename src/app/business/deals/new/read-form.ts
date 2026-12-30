import { z } from 'zod'
import { centsFrom, WHOLE_DOLLARS } from '@/domain/money'
import { dealInput, type DealInput } from '@/server/services/deals'

/** Turns the builder's form into checked input. Prices arrive in whole dollars, one per range, smallest block first. */
export function readDealForm(
  form: FormData,
): { ok: true; data: DealInput } | { ok: false; errors: Partial<Record<string, string[]>> } {
  const prices = form.getAll('price').map((p) => centsFrom(String(p)))
  const badPrice = prices.includes(null) ? { ownPrices: [WHOLE_DOLLARS] } : null
  const input = dealInput.safeParse({
    ...Object.fromEntries(form),
    jobId: String(form.get('jobId') ?? '') || undefined,
    extraAreaIds: form.getAll('extraAreaIds').map(String),
    ownPrices: prices.length && !badPrice ? prices : undefined,
  })
  if (input.success && !badPrice) return { ok: true, data: input.data }
  return { ok: false, errors: { ...(input.error && z.flattenError(input.error).fieldErrors), ...badPrice } }
}
