import { useEffect, useRef } from 'react'

/** Moves focus to the first marked field after a failed submit, so nobody has to hunt for it. */
export function useFirstError(state: unknown) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [state])
  return form
}
