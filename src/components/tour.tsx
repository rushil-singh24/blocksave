'use client'

import Link from 'next/link'
import { useSyncExternalStore, type ReactNode } from 'react'
import { Button } from './button'

type TryAs = (form: FormData) => Promise<void>
interface Step {
  title: string
  /** What is going on in the story. */
  story: string
  /** What to click, in the words on the button. */
  todo: ReactNode
  go?: { href: string; label: string }
  who?: 'maria' | 'dev'
}

const STEPS: Step[] = [
  {
    title: 'Maria has one job',
    who: 'maria',
    story:
      'Maria cleans gutters. Joan, on Sherbrook Street, booked her by phone for a Thursday. That is a long drive for one home.',
    todo: (
      <>
        On the calendar, choose <strong>Open a block around this job</strong>.
      </>
    ),
  },
  {
    title: 'Pick who hears about it',
    story: 'Each price comes from the crew time saved by making one trip. Maria can change any of them.',
    todo: (
      <>
        Tick <strong>Minnesota Street</strong>, look at the prices, then choose{' '}
        <strong>Open the block</strong> at the bottom.
      </>
    ),
  },
  {
    title: 'Klaviyo tells the neighbors',
    story:
      'People who usually respond hear first. The rest hear a day later if spots are left. In this demo the emails are simulated, so nobody real is contacted.',
    todo: <>Open the message log and read one.</>,
    go: { href: '/outbox', label: 'See the messages' },
  },
  {
    title: 'Dev finds the block',
    who: 'dev',
    story:
      'Dev lives on Sherbrook Street and sees the open block here, even before an email. Dev can see the price now, and the price if more homes join.',
    todo: (
      <>
        Choose <strong>See this block</strong>, then <strong>Join</strong>.
      </>
    ),
  },
  {
    title: 'The price drops for everyone',
    who: 'maria',
    story: 'As more neighbors join, everyone pays less, including Joan.',
    todo: (
      <>
        Open your Sherbrook Street block and choose <strong>Simulate neighbors</strong>. Then choose{' '}
        <strong>Advance to cutoff</strong>.
      </>
    ),
    go: { href: '/business/deals', label: 'Your blocks' },
  },
  {
    title: 'Do the work',
    story: 'The crew gets one route with every stop in order.',
    todo: (
      <>
        On the same block, open <strong>Route</strong>, tick the homes and choose{' '}
        <strong>Mark homes served</strong>.
      </>
    ),
  },
  {
    title: 'Learn where to go next',
    story: 'Clicks and joins come back and change the ranking.',
    todo: (
      <>
        On the calendar, choose <strong>Refresh responses</strong>. Sherbrook Street moves from number 3 to
        number 2.
      </>
    ),
    go: { href: '/business', label: 'Calendar' },
  },
  {
    title: 'See the results',
    story: 'The dashboard shows what Maria earned, and only combined totals for other companies.',
    todo: <>That is the whole loop. Look around as long as you like.</>,
    go: { href: '/business/dashboard', label: 'Dashboard' },
  },
]

const KEY = 'blocksave-tour'
const CHANGED = 'blocksave-tour-changed'
function setStep(step: number | null) {
  if (step === null) sessionStorage.removeItem(KEY)
  else sessionStorage.setItem(KEY, String(step))
  window.dispatchEvent(new Event(CHANGED))
}
const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}
const useStep = () => {
  const saved = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(KEY),
    () => null,
  )
  return saved !== null && STEPS[Number(saved)] ? Number(saved) : null
}

/** Starts the tour as Maria. */
export function StartTour({ tryAs }: { tryAs: TryAs }) {
  return (
    <form
      action={tryAs}
      onSubmit={() => setStep(0)}
      className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2"
    >
      <input type="hidden" name="who" value="maria" />
      <Button type="submit">Take the guided tour</Button>
      <p className="text-slate">Eight short steps with made-up people. No account needed.</p>
    </form>
  )
}

export function Tour({ tryAs }: { tryAs: TryAs }) {
  const step = useStep()
  if (step === null) return null
  const { title, story, todo, go, who } = STEPS[step]!
  return (
    <aside
      data-tour
      aria-label="Guided tour"
      className="fixed inset-x-3 bottom-12 z-40 rounded-sign border-2 border-asphalt bg-paper p-4 sm:left-auto sm:w-[23rem] print:hidden"
    >
      <div aria-live="polite">
        <p className="text-sm text-slate">
          Step {step + 1} of {STEPS.length}
        </p>
        <h2 className="text-lg">{title}</h2>
        <p className="mt-1 text-sm max-sm:hidden">{story}</p>
        <p className="mt-2">{todo}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {who && step > 0 && (
          <form action={tryAs}>
            <input type="hidden" name="who" value={who} />
            <button className="min-h-11 cursor-pointer font-semibold text-sign underline underline-offset-4">
              Switch to {who === 'dev' ? 'Dev' : 'Maria'}
            </button>
          </form>
        )}
        {go && (
          <Link
            href={go.href}
            className="inline-flex min-h-11 items-center font-semibold text-sign underline underline-offset-4"
          >
            {go.label}
          </Link>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => setStep(null)}
          className="min-h-11 cursor-pointer text-slate underline underline-offset-4"
        >
          Close
        </button>
        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className="min-h-11 cursor-pointer font-semibold text-sign underline underline-offset-4"
          >
            Back
          </button>
        )}
        {step < STEPS.length - 1 && <Button onClick={() => setStep(step + 1)}>Next</Button>}
      </div>
    </aside>
  )
}
