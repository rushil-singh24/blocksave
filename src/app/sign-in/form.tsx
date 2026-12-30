'use client'

import { useActionState } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { signInAction } from './actions'

export function SignInForm() {
  const [problem, action, pending] = useActionState(signInAction, null)
  return (
    <form action={action} className="space-y-5">
      {problem && <Notice tone="error">{problem}</Notice>}
      <Field label="Email" name="email" type="email" autoComplete="email" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <Button type="submit" disabled={pending}>
        {pending ? 'Signing in' : 'Sign in'}
      </Button>
    </form>
  )
}
