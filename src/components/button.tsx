import type { ButtonHTMLAttributes } from 'react'

const looks = {
  /** Amber. One per screen. */
  main: 'bg-amber text-asphalt hover:bg-amber-deep',
  plain: 'border-2 border-sign bg-paper text-sign hover:bg-fog',
} as const

export function buttonClass(look: keyof typeof looks = 'plain') {
  return `inline-flex min-h-11 items-center justify-center rounded-control px-5 py-2 font-sign text-lg font-bold disabled:cursor-not-allowed disabled:opacity-50 ${looks[look]}`
}

export function Button({
  look,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return <button type="button" {...props} className={`${buttonClass(look)} ${className}`} />
}
