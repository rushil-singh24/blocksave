import { useId } from 'react'
import { OTHER_FOR_HOMEOWNERS, SERVICES, type Service } from '@/domain/services'
import { Checkbox } from './field'
import { SERVICE_GROUPS } from './service-groups'

/** One checkbox per service, named by its slug. */
export function ServiceChoices({
  chosen = [],
  error,
  asHeading = false,
}: {
  chosen?: readonly string[]
  error?: string
  asHeading?: boolean
}) {
  const id = useId()
  const box = (slug: Service, label: string) => (
    <div
      key={slug}
      className="[&>label]:min-h-11 [&>label]:items-center [&>label]:gap-2 [&>label]:leading-tight [&_input]:mt-0"
    >
      <Checkbox name={slug} defaultChecked={chosen.includes(slug)}>
        {label}
      </Checkbox>
    </div>
  )
  return (
    <fieldset aria-describedby={error ? id : undefined}>
      <legend className="mb-1 font-semibold">
        {asHeading ? <h2 className="mb-1 text-xl">Services you would like</h2> : 'Services you would like'}
      </legend>
      {error && (
        <p id={id} className="mb-1 text-sm text-stop">
          {error}
        </p>
      )}
      {SERVICE_GROUPS.map((group) => (
        <div
          key={group.label}
          role="group"
          aria-label={group.label}
          className="border-t border-curb pt-2 pb-3"
        >
          <p aria-hidden="true" className="text-sm font-semibold text-slate">
            {group.label}
          </p>
          <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">
            {group.services.map((slug) => box(slug, SERVICES[slug]))}
          </div>
        </div>
      ))}
      <div className="border-t border-curb pt-2">{box('other', OTHER_FOR_HOMEOWNERS)}</div>
    </fieldset>
  )
}
