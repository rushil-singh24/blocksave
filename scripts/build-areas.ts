/** Downloads the demo city's areas once and saves them, so the app runs offline. */
import { writeFileSync } from 'node:fs'
import { fetchAreas } from '../src/integrations/census/client'

/** Hand-written names: a street inside each area, then the neighborhood. */
const LABELS: Record<string, string> = {
  '420031403003': 'Solway Street, Squirrel Hill',
  '420031408003': 'Sherbrook Street, Squirrel Hill',
  '420031517003': 'Minnesota Street, Greenfield',
  '420030703001': 'Elmer Street, Shadyside',
  '420031412003': 'Hartwood Drive, Point Breeze',
  '420031106002': 'Grafton Street, Highland Park',
  '420031918001': 'Harex Way, Brookline',
  '420032023003': 'Rosegarden Road, Banksville',
}

const areas = await fetchAreas(Object.keys(LABELS))
if (areas.length !== Object.keys(LABELS).length)
  throw new Error(`Expected ${Object.keys(LABELS).length} areas, got ${areas.length}`)
const labeled = areas.map((a) => ({ ...a, label: LABELS[a.id]! })).sort((a, b) => a.id.localeCompare(b.id))
writeFileSync('fixtures/areas.json', `${JSON.stringify(labeled, null, 1)}\n`)
console.table(labeled.map(({ label, homes, hopMinutes }) => ({ label, homes, hopMinutes })))
