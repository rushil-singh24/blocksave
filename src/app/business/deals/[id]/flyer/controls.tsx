'use client'

import { useActionState } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { plural } from '@/components/format'
import { handedOutAction } from './actions'

export const PrintButton = ({ children }: { children: string }) => (
  <Button look="main" className="w-full" onClick={() => window.print()}>
    {children}
  </Button>
)

export function HandedOutForm({
  dealId,
  areaId,
  handedOut,
  max,
}: {
  dealId: string
  areaId: string
  handedOut: number
  max: number
}) {
  const [state, action, pending] = useActionState(handedOutAction, null)
  const problem = state && 'error' in state ? state : null
  return (
    <form action={action} noValidate className="space-y-3">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="areaId" value={areaId} />
      <Field
        label="Total handed out so far"
        name="handedOut"
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        step={1}
        required
        key={problem?.value ?? handedOut}
        defaultValue={problem?.value ?? handedOut}
        error={problem?.error}
        hint="Count every flyer for this neighborhood. Saving replaces the old total."
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving' : 'Save total'}
        </Button>
        <p role="status" className="font-semibold text-sign">
          {state && 'saved' in state && !pending ? `Saved: ${plural(state.saved, 'flyer')}.` : ''}
        </p>
      </div>
    </form>
  )
}
