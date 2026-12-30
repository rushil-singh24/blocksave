'use client'

import Link from 'next/link'
import { startTransition, useActionState } from 'react'
import { Button } from '@/components/button'
import { Field } from '@/components/field'
import { Notice } from '@/components/notice'
import { useFirstError } from '@/components/use-first-error'
import { addJobAction, removeJobAction } from './actions'

export function JobForm({ date, today, cancelHref }: { date: string; today: string; cancelHref: string }) {
  const [state, action, pending] = useActionState(addJobAction, null)
  const form = useFirstError(state)
  const errors = state?.errors ?? {}
  return (
    // Sent by hand, because React empties a form after its action and the owner's typing must survive an error.
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        startTransition(() => action(data))
      }}
    >
      <h2 className="text-xl">Add a job</h2>
      <p className="mt-1 text-sm text-slate">
        For a customer booked outside BlockSave. Their details stay private, and we never email them.
      </p>
      {state?.message && (
        <div className="mt-3">
          <Notice tone="error">{state.message}</Notice>
        </div>
      )}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field
          label="Customer name"
          name="customerName"
          autoComplete="off"
          required
          error={errors.customerName?.[0]}
        />
        <Field
          label="Date"
          name="serviceDate"
          type="date"
          min={today}
          defaultValue={date}
          required
          error={errors.serviceDate?.[0]}
        />
        <div className="sm:col-span-2">
          <Field
            label="Street address"
            name="address"
            autoComplete="off"
            required
            hint="With city and ZIP"
            error={errors.address?.[0]}
          />
        </div>
        <Field
          label="Arrive from"
          name="windowStart"
          type="time"
          defaultValue="09:00"
          required
          error={errors.windowStart?.[0]}
        />
        <Field
          label="Arrive until"
          name="windowEnd"
          type="time"
          defaultValue="11:00"
          required
          error={errors.windowEnd?.[0]}
        />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button look="main" type="submit" disabled={pending}>
          {pending ? 'Adding the job' : 'Add this job'}
        </Button>
        <Link
          scroll={false}
          href={cancelHref}
          className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
        >
          Cancel
        </Link>
      </div>
    </form>
  )
}

export function RemoveJob({ jobId, customer }: { jobId: string; customer: string }) {
  return (
    <form
      action={removeJobAction}
      onSubmit={(e) => {
        if (!window.confirm(`Remove ${customer} from your calendar?`)) e.preventDefault()
      }}
    >
      <input type="hidden" name="jobId" value={jobId} />
      <button
        type="submit"
        className="min-h-11 cursor-pointer font-semibold text-sign underline underline-offset-4"
      >
        Remove job
      </button>
    </form>
  )
}
