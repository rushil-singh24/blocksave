'use client'

import { useActionState } from 'react'
import { Button } from '@/components/button'
import { Checkbox } from '@/components/field'
import { Notice } from '@/components/notice'
import { ServiceChoices } from '@/components/service-choices'
import { servicesAction, startAction } from '../actions'

export function ServicesForm({ current }: { current: string[] }) {
  const [state, action, pending] = useActionState(servicesAction, null)
  const problem = state?.saved === false ? state : null
  return (
    <form action={action} className="space-y-4">
      <ServiceChoices asHeading chosen={problem?.chosen ?? current} error={problem?.message} />
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving' : 'Save services'}
        </Button>
        <p role="status">{state?.saved && !pending ? 'Saved.' : ''}</p>
      </div>
    </form>
  )
}

export function TurnOnForm({ alertsText }: { alertsText: string }) {
  const [problem, action, pending] = useActionState(startAction, null)
  return (
    <form action={action} className="space-y-4">
      {problem && <Notice tone="error">{problem}</Notice>}
      <Checkbox name="wantsAlerts">{alertsText}</Checkbox>
      <Button type="submit" disabled={pending}>
        {pending ? 'Turning on' : 'Turn alerts on'}
      </Button>
    </form>
  )
}
