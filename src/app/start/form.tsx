'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { FormSection, ShopFields, type FieldErrors, type ShopValues } from '@/components/shop-fields'
import { useFirstError } from '@/components/use-first-error'
import { startAction } from './actions'

const EMPTY: ShopValues = { shopName: '', service: '', basePrice: '', lowestPrice: '', minutesPerJob: '', crewCostPerHour: '', homesPerDay: '', address: '', zip: '', radiusMiles: '10' }

function OwnerFields({ errors }: { errors: FieldErrors }) {
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const bind = (key: keyof typeof values) => ({ name: key, value: values[key], onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value })), error: errors[key]?.[0], required: true })
  return (
    <FormSection title="Your account">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name" autoComplete="name" {...bind('name')} />
        <Field label="Email" type="email" autoComplete="email" hint="You sign in with this." {...bind('email')} />
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 10 characters." {...bind('password')} />
      </div>
    </FormSection>
  )
}

export function StartForm({ needsAccount }: { needsAccount: boolean }) {
  const [state, action, pending] = useActionState(startAction, null)
  const form = useFirstError(state)
  const errors = state?.errors ?? {}
  return (
    <form ref={form} action={action} noValidate className="space-y-10">
      {needsAccount && <OwnerFields errors={errors} />}
      <ShopFields initial={EMPTY} errors={errors} />
      <div>
        {state && <div className="mb-4"><Notice tone="error">{state.message}</Notice></div>}
        <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">{pending ? 'Setting up your shop' : 'Set up my shop'}</Button>
        <p className="mt-3 text-sm text-slate">You can change your shop details later. Nothing is sent to anyone until you open a block.</p>
      </div>
    </form>
  )
}
