import { useId, type InputHTMLAttributes, type ReactNode } from 'react'

export const inputClass =
  'min-h-11 w-full rounded-control border-2 border-control bg-paper px-3 py-2 text-base aria-invalid:border-stop'

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: string
  error?: string
}

export function Field({ label, hint, error, ...props }: FieldProps) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <input
        id={id}
        {...props}
        className={inputClass}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-note` : undefined}
      />
      {(error || hint) && (
        <p id={`${id}-note`} className={`mt-1 text-sm ${error ? 'text-stop' : 'text-slate'}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

export function Checkbox({
  name,
  defaultChecked,
  children,
}: {
  name: string
  defaultChecked?: boolean
  children: ReactNode
}) {
  return (
    <label className="flex cursor-pointer gap-3 py-1">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 size-6 shrink-0 accent-sign"
      />
      <span>{children}</span>
    </label>
  )
}
