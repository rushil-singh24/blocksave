'use client'

import { useActionState, useEffect } from 'react'
import { Button } from '@/components/button'
import { Checkbox, Field } from '@/components/field'
import { money } from '@/components/format'
import { Notice } from '@/components/notice'
import { joinAction } from './actions'

/** Visits already reported by this page load. Two reports at once would arrive before the cookie is set. */
const reported = new Set<string>()

interface Props {
  slug: string
  via: 'email' | 'flyer' | 'link'
  token: string | null
  code: string | null
  isKnown: boolean
  /** What this person would pay if they joined now. */
  joinPriceCents: number
  updatesText: string
  alertsText: string
}

export function JoinForm({ slug, via, token, code, isKnown, joinPriceCents, updatesText, alertsText }: Props) {
  const [state, action, pending] = useActionState(joinAction, null)

  useEffect(() => {
    const visit = `${slug}:${via}`
    if (reported.has(visit)) return
    reported.add(visit)
    void fetch('/api/visits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, via, token, code }), keepalive: true }).catch(() => undefined)
  }, [slug, via, token, code])

  if (state?.status === 'joined') {
    return (
      <Notice>
        <h2 className="text-xl">You joined the block</h2>
        <p className="mt-1">Your price is {money(state.priceCents)} or less. It can still drop as neighbors join, and it never goes up.</p>
        <p className="mt-1">{state.willEmail ? 'We will email you about this booking.' : 'You did not ask for booking emails, so keep this page’s link to check back.'}</p>
      </Notice>
    )
  }
  const problem = state?.status === 'problem' ? state : null
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="via" value={via} />
      <input type="hidden" name="token" value={token ?? ''} />
      <input type="hidden" name="code" value={code ?? ''} />
      {problem && <Notice tone="error">{problem.message}</Notice>}
      {isKnown ? (
        <p>You have already signed up, so we have your address.</p>
      ) : (
        <>
          <Field label="Your name" name="name" autoComplete="name" required defaultValue={problem?.values?.name} error={problem?.errors?.name?.[0]} />
          <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={problem?.values?.email} error={problem?.errors?.email?.[0]} />
          <Field label="Street address" name="address" autoComplete="street-address" required hint="With city and zip code. Only this business will see it." defaultValue={problem?.values?.address} error={problem?.errors?.address?.[0]} />
          <div className="space-y-2">
            <Checkbox name="wantsUpdates" defaultChecked={problem?.values?.wantsUpdates}>{updatesText}</Checkbox>
            <Checkbox name="wantsAlerts" defaultChecked={problem?.values?.wantsAlerts}>{alertsText}</Checkbox>
          </div>
        </>
      )}
      <Button look="main" type="submit" disabled={pending} className="w-full">{pending ? 'Joining' : `Join for ${money(joinPriceCents)}`}</Button>
      <p className="text-sm text-slate">No payment now. You pay the crew after the work is done.</p>
    </form>
  )
}
