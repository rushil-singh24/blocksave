/** One neighbor in a separate process, for last-spot.test.ts. Arguments: database file, deal, neighborhood, number. */
import { openDatabase } from '../db/client'
import { joinDeal } from './joins'

const [file, dealId, areaId, n] = process.argv.slice(2) as [string, string, string, string]
const db = openDatabase(file)
const [lat, lon] = [Number(process.env.LAT), Number(process.env.LON)]

// Say when ready, then wait, so that everyone tries at the same moment.
process.stdin.once('data', () => {
  const result = joinDeal(
    db,
    { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' },
    dealId,
    {
      name: `Person ${n}`,
      email: `p${n}@demo.test`,
      address: `${n} Test Way`,
      wantsUpdates: true,
      wantsAlerts: false,
      place: { matchedAddress: `${n} Test Way`, areaId, lat, lon },
    },
    'link',
  )
  process.stdout.write(JSON.stringify(result), () => process.exit(0))
})
process.stdout.write('ready\n')
