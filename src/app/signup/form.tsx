'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/button'
import { Checkbox, Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { ServiceChoices } from '@/components/service-choices'
import { signupAction } from './actions'

export function SignupForm({ hasAccount, name, alertsText }: { hasAccount: boolean; name?: string; alertsText: string }) {
  const [problem, action, pending] = useActionState(signupAction, null)
  // Kept in the browser, so an error elsewhere does not clear it and the server never sends it back.
  const [password, setPassword] = useState('')
  const { values, errors } = problem ?? {}
  return (
    <form action={action} className="space-y-6">
      {problem && <Notice tone="error">{problem.message}</Notice>}
      <Field label="Your name" name="name" autoComplete="name" required defaultValue={values?.name ?? name} error={errors?.name?.[0]} />
      {!hasAccount && (
        <>
          <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={values?.email} error={errors?.email?.[0]} />
          <Field label="Password" name="password" type="password" autoComplete="new-password" required minLength={10} hint="At least 10 characters."
            value={password} onChange={(e) => setPassword(e.target.value)} error={errors?.password?.[0]} />
        </>
      )}
      <Field label="Street address" name="address" autoComplete="street-address" required hint="With city and zip code. A business sees it only after you join its block."
        defaultValue={values?.address} error={errors?.address?.[0]} />
      <ServiceChoices chosen={values?.services} error={errors?.services?.[0]} />
      <div className="border-t border-curb pt-5">
        <Checkbox name="wantsAlerts" defaultChecked={values?.wantsAlerts}>{alertsText}</Checkbox>
        <p className="mt-1 pl-9 text-sm text-slate">This is optional. Without it you still get an account, but we will not email you when a crew is coming.</p>
      </div>
      <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">{pending ? 'Signing up' : 'Sign up'}</Button>
    </form>
  )
}
