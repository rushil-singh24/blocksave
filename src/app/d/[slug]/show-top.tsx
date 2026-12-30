'use client'

import { useEffect } from 'react'

/** After joining or leaving, brings the answer and the street back into view. The form was further down. */
export function ShowTop() {
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [])
  return null
}
