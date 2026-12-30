'use client'

import { useActionState, type ReactNode } from 'react'
import { Button } from '@/components/button'
import { Notice } from '@/components/notice'
import { completeAction } from './actions'

export const PrintButton = () => (
  <Button onClick={() => window.print()} className="print:hidden">
    Print job sheet
  </Button>
)

/** Wraps the stops, so the tick box sits beside each home. */
export function ServedForm({
  dealId,
  note,
  children,
}: {
  dealId: string
  note: string
  children: ReactNode
}) {
  const [problem, action, pending] = useActionState(completeAction, null)
  return (
    <form action={action}>
      <input type="hidden" name="dealId" value={dealId} />
      {children}
      <div className="mt-6 space-y-4 print:hidden">
        {problem && <Notice tone="error">{problem}</Notice>}
        <Button look="main" type="submit" disabled={pending}>
          {pending ? 'Saving' : 'Mark homes served'}
        </Button>
        <p className="max-w-[60ch] text-slate">{note}</p>
      </div>
    </form>
  )
}
