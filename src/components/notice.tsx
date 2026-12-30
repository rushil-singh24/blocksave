import type { ReactNode } from 'react'

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`border-l-4 bg-paper px-4 py-3 ${tone === 'error' ? 'border-stop text-stop' : 'border-sign'}`}
    >
      {children}
    </div>
  )
}
