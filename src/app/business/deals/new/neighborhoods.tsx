import { plural } from '@/components/format'
import type { BuilderArea } from './builder'

const alerts = (people: number | null) =>
  people === null ? 'Fewer than 5 alerts' : people === 0 ? 'No alerts yet' : plural(people, 'alert')

/** The same neighborhoods as the map, as checkboxes. */
export function Neighborhoods({
  main,
  nearby,
  extraIds,
  onToggle,
  hasJob,
  max,
}: {
  main: BuilderArea
  nearby: BuilderArea[]
  extraIds: string[]
  onToggle: (id: string) => void
  hasJob: boolean
  max: number
}) {
  const isFull = extraIds.length >= max
  return (
    <fieldset>
      <legend className="max-w-[55ch] text-slate">
        {nearby.length
          ? `Add up to ${max} more nearby. They share one trip and one price, so each longer drive makes the discount a little smaller.`
          : 'No other neighborhood is close enough to share this trip.'}
      </legend>
      <ul className="mt-3 border-t border-curb">
        {[main, ...nearby].map((a, i) => {
          const isMain = i === 0,
            isOn = isMain || extraIds.includes(a.id)
          return (
            <li key={a.id} className="border-b border-curb">
              <label
                className={`grid min-h-11 grid-cols-[1.5rem_1.25rem_1fr_auto] items-center gap-x-3 py-2 ${isMain || (isFull && !isOn) ? '' : 'cursor-pointer hover:bg-paper'}`}
              >
                <input
                  type="checkbox"
                  name={isMain ? undefined : 'extraAreaIds'}
                  value={a.id}
                  checked={isOn}
                  disabled={isMain || (isFull && !isOn)}
                  onChange={() => onToggle(a.id)}
                  className="size-6 accent-sign"
                />
                <span className="font-sign text-xl font-black tabular-nums text-sign">
                  <span className="sr-only">Number </span>
                  {i + 1}
                </span>
                <span className="leading-snug">
                  <span className="font-semibold">{a.label}</span>
                  <span className="block text-sm text-slate">
                    {isMain
                      ? hasJob
                        ? 'Your job is here, always included'
                        : 'Main neighborhood, always included'
                      : `About ${Math.max(1, Math.round(a.driveMinutes))} min from ${main.label.split(',')[0]}`}
                  </span>
                </span>
                <span className="text-right text-sm tabular-nums">{alerts(a.people)}</span>
              </label>
            </li>
          )
        })}
      </ul>
      {isFull && <p className="mt-2 text-sm">That is the most for one trip.</p>}
    </fieldset>
  )
}
