'use client'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Button } from '@/components/button'

export const BlockMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false,
  loading: () => <div className="grid h-80 place-items-center bg-curb text-slate">Loading the map</div>,
})

export function CopyLink({ url }: { url: string }) {
  const [result, setResult] = useState('')
  // Browsers only allow copying on a secure address, so say what to do when it is refused.
  const copy = () =>
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(url))
      .then(
        () => setResult('Copied'),
        () => setResult('Could not copy. Select the link above instead.'),
      )
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Button onClick={copy}>Copy link</Button>
      <span role="status">{result}</span>
    </div>
  )
}

/** Shows new joins without a reload, while the tab is visible. */
export function KeepFresh() {
  const router = useRouter()
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, 5_000)
    return () => clearInterval(timer)
  }, [router])
  return null
}
