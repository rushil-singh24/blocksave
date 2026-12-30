import { PRIVACY_FLOOR } from './config'

export interface Reach {
  label: string
  /** Null means 1 to 4. The real number stays on the server. */
  people: number | null
}

/** Call this on the server, before a count is given to a page. */
export const hideSmall = (people: number): number | null =>
  people > 0 && people < PRIVACY_FLOOR ? null : people

const list = (items: string[]) =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** Who hears about a block, or null for nobody. A total never includes a hidden count, because subtracting would reveal it. */
export function reachText(areas: Reach[]): string | null {
  const known = areas.reduce((total, a) => total + (a.people ?? 0), 0)
  const hidden = areas.filter((a) => a.people === null).map((a) => a.label.split(',')[0]!)
  const each = hidden.length > 1 ? 'in each of ' : 'in '
  if (known === 0)
    return hidden.length === 0
      ? null
      : `Fewer than 5 people${areas.length > 1 ? ` ${each}${list(hidden)}` : ''}`
  return `${known} people${hidden.length ? `, and fewer than 5 ${each}${list(hidden)}` : ''}`
}
