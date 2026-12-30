'use client'

import { useActionState, useState } from 'react'
import { ExampleButton } from '@/components/example-button'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { FormSection, ShopFields, type FieldErrors, type ShopValues } from '@/components/shop-fields'
import { useFirstError } from '@/components/use-first-error'
import { startAction } from './actions'

const EMPTY: ShopValues = {
  shopName: '',
  service: '',
  customService: '',
  basePrice: '',
  lowestPrice: '',
  minutesPerJob: '',
  setupMinutesSaved: '0',
  crewCostPerHour: '',
  homesPerDay: '',
  address: '',
  zip: '',
  radiusMiles: '10',
}

/** Made-up details for a demo. The address is one of the seeded ones, so it works without the internet. */
const EXAMPLE = {
  owner: { name: 'Sam Okafor', password: 'demo-password' },
  shop: {
    ...EMPTY,
    shopName: 'Bright Side Gutters',
    service: 'gutter-cleaning',
    basePrice: '175',
    lowestPrice: '105',
    minutesPerJob: '45',
    setupMinutesSaved: '10',
    crewCostPerHour: '120',
    homesPerDay: '8',
    address: '9002 Rosegarden Road',
    zip: '15217',
  } satisfies ShopValues,
}

function OwnerFields({
  initial,
  errors,
}: {
  initial: { name: string; email: string; password: string }
  errors: FieldErrors
}) {
  const [values, setValues] = useState(initial)
  const bind = (key: keyof typeof values) => ({
    name: key,
    value: values[key],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value })),
    error: errors[key]?.[0],
    required: true,
  })
  return (
    <FormSection title="Your account">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Your name" autoComplete="name" {...bind('name')} />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          hint="You sign in with this."
          {...bind('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          {...bind('password')}
        />
      </div>
    </FormSection>
  )
}

export function StartForm({ needsAccount, canFill }: { needsAccount: boolean; canFill: boolean }) {
  const [state, action, pending] = useActionState(startAction, null)
  const form = useFirstError(state)
  const errors = state?.errors ?? {}
  /** The made-up email. A new one draws the fields again with the example in them. */
  const [filled, setFilled] = useState('')
  return (
    <form ref={form} action={action} noValidate className="space-y-10">
      {canFill && <ExampleButton name="sam" onFill={setFilled} />}
      {needsAccount && (
        <OwnerFields
          key={`owner ${filled}`}
          initial={filled ? { ...EXAMPLE.owner, email: filled } : { name: '', email: '', password: '' }}
          errors={errors}
        />
      )}
      <ShopFields key={`shop ${filled}`} initial={filled ? EXAMPLE.shop : EMPTY} errors={errors} />
      <div>
        {state && (
          <div className="mb-4">
            <Notice tone="error">{state.message}</Notice>
          </div>
        )}
        <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? 'Setting up your shop' : 'Set up my shop'}
        </Button>
        <p className="mt-3 text-sm text-slate">
          You can change your shop details later. No homeowner hears from you until you open a block.
        </p>
      </div>
    </form>
  )
}
