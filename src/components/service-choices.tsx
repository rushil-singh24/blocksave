import { useId } from 'react'
import { SERVICES } from '@/domain/services'
import { Checkbox } from './field'

/** One checkbox per service, named by its slug. */
export function ServiceChoices({ chosen = [], error, asHeading = false }: { chosen?: readonly string[]; error?: string; asHeading?: boolean }) {
  const id = useId()
  return (
    <fieldset aria-describedby={error ? id : undefined}>
      <legend className="mb-1 font-semibold">{asHeading ? <h2 className="mb-1 text-xl">Services you would like</h2> : 'Services you would like'}</legend>
      {error && <p id={id} className="mb-1 text-sm text-stop">{error}</p>}
      <div className="grid gap-x-6 sm:grid-cols-2">
        {Object.entries(SERVICES).map(([slug, label]) => (
          <div key={slug} className="[&>label]:min-h-11 [&>label]:items-center [&_input]:mt-0"><Checkbox name={slug} defaultChecked={chosen.includes(slug)}>{label}</Checkbox></div>
        ))}
      </div>
    </fieldset>
  )
}
