'use client'

import { Button } from './button'

/** Fills a signup form with made-up details, for demos on this computer. It never ticks a consent box. */
export function ExampleButton({ name, onFill }: { name: string; onFill: (email: string) => void }) {
  // getRandomValues also works on a phone over plain http, where randomUUID is missing.
  const newEmail = () => `${name}-${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}@example.test`
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Button onClick={() => onFill(newEmail())}>Fill in an example</Button>
      <p className="text-sm text-slate">For demos. Made-up details, and the password is demo-password.</p>
    </div>
  )
}
