'use client'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export const BlockMap = dynamic(() => import('@/components/street-map').then((m) => m.StreetMap), {
  ssr: false, loading: () => <div className="grid h-80 place-items-center bg-curb text-slate">Loading the map</div>,
})

/** Shows new joins without a reload, while the tab is visible. */
export function KeepFresh() {
  const router = useRouter()
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) router.refresh() }, 5_000)
    return () => clearInterval(timer)
  }, [router])
  return null
}
