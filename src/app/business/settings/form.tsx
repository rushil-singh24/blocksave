'use client'

import { useActionState } from 'react'
import { Button } from '@/components/button'
import { Notice } from '@/components/notice'
import { ShopFields, type ShopValues } from '@/components/shop-fields'
import { useFirstError } from '@/components/use-first-error'
import { saveShopAction } from './actions'

export function SettingsForm({ initial }: { initial: ShopValues }) {
  const [state, action, pending] = useActionState(saveShopAction, null)
  const form = useFirstError(state)
  return (
    <form ref={form} action={action} noValidate className="space-y-10">
      <ShopFields initial={initial} errors={state?.errors ?? {}} />
      <div className="space-y-4">
        {state && <Notice tone={state.saved ? 'info' : 'error'}>{state.message}</Notice>}
        <Button look="main" type="submit" disabled={pending} className="w-full sm:w-auto">
          {pending ? 'Saving' : 'Save changes'}
        </Button>
      </div>
    </form>
  )
}
