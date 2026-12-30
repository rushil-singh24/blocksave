'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/button'
import { ExampleButton } from '@/components/example-button'
import { Checkbox, Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { ServiceChoices } from '@/components/service-choices'
import { FormSection } from '@/components/shop-fields'
import { useFirstError } from '@/components/use-first-error'
import { signupAction } from './actions'

/** Made-up details for a demo. The address is one of the seeded ones, so it works without the internet. */
const EXAMPLE = {
  name: 'Jordan Ellis',
  address: '9002 Sherbrook Street',
  services: ['gutter-cleaning', 'window-washing', 'lawn-care'],
}

export function SignupForm({
  hasAccount,
  name,
  alertsText,
  canFill,
}: {
  hasAccount: boolean
  name?: string
  alertsText: string
  canFill: boolean
}) {
  const [problem, action, pending] = useActionState(signupAction, null)
  const form = useFirstError(problem)
  // Kept in the browser, so an error elsewhere does not clear it and the server never sends it back.
  const [password, setPassword] = useState('')
  const [example, setExample] = useState<{ email: string; over: typeof problem } | null>(null)
  const { errors } = problem ?? {}
  // The example wins until the next submit, whose answer carries whatever was in the form.
  const isFilled = example?.over === problem && example !== null
  const values = isFilled ? { ...EXAMPLE, email: example.email } : problem?.values
  const fill = (email: string) => {
    setExample({ email, over: problem })
    setPassword('demo-password')
  }
  const drawn = isFilled ? example.email : 'typed'

  return (
    <form ref={form} action={action} className="space-y-10">
      {canFill && <ExampleButton name="jordan" onFill={fill} />}
      {problem && <Notice tone="error">{problem.message}</Notice>}
      <FormSection title="About you">
        <div key={drawn} className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Your name"
            name="name"
            autoComplete="name"
            required
            defaultValue={values?.name ?? name}
            error={errors?.name?.[0]}
          />
          {!hasAccount && (
            <>
              <Field
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                required
                hint="You sign in with this."
                defaultValue={values?.email}
                error={errors?.email?.[0]}
              />
              <Field
                label="Password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={10}
                hint="At least 10 characters."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={errors?.password?.[0]}
              />
            </>
          )}
        </div>
      </FormSection>
      <FormSection title="Your home">
        <div key={drawn} className="space-y-5">
          <Field
            label="Street address"
            name="address"
            autoComplete="street-address"
            required
            hint="With city and zip code. A business sees it only after you join its block."
            defaultValue={values?.address}
            error={errors?.address?.[0]}
          />
          <ServiceChoices chosen={values?.services} error={errors?.services?.[0]} />
        </div>
      </FormSection>
      <FormSection title="Email alerts">
        {/* Outside the parts the example draws again. Only the person ever ticks this. */}
        <div className="rounded-sign border-2 border-control bg-paper p-4">
          <Checkbox name="wantsAlerts" defaultChecked={problem?.values.wantsAlerts}>
            {alertsText}
          </Checkbox>
        </div>
        <p className="text-slate">
          This is optional. Without it you still get an account and can see open blocks here, but we will not
          email you when a crew is coming.
        </p>
        <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? 'Signing up' : 'Sign up'}
        </Button>
      </FormSection>
    </form>
  )
}
