import { existsSync } from 'node:fs'
import { count, eq } from 'drizzle-orm'
import { klaviyoClient } from '../src/integrations/klaviyo/client'
import { klaviyoGateway } from '../src/integrations/klaviyo/gateway'
import { openDatabase, migrateDatabase } from '../src/server/db/client'
import { homeowner } from '../src/server/db/schema'
import { clearDatabase, seedDemo } from '../src/server/demo/seed'
import { parseEnv } from '../src/server/env-schema'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const env = parseEnv(process.env)
const db = openDatabase(env.databasePath)
migrateDatabase(db)

const real = db.select({ n: count() }).from(homeowner).where(eq(homeowner.isSimulated, false)).get()!.n
if (real > 0 && !process.argv.includes('--reset')) {
  console.error(
    `This database has ${real} people who are not simulated. To delete everything and start over, run: pnpm db:seed --reset`,
  )
  process.exit(1)
}
clearDatabase(db)
if (env.klaviyoApiKey)
  console.log('Sending simulated history to Klaviyo and reading it back. This takes about a minute.')
try {
  const result = await seedDemo(
    db,
    new Date(),
    env.klaviyoApiKey ? klaviyoGateway(klaviyoClient(env.klaviyoApiKey, 5), env.emailAllowlist) : undefined,
    (line) => console.log(line),
  )
  console.log(
    `Seeded ${result.homeowners} simulated homeowners in ${result.areas} neighborhoods (${env.mode} mode).`,
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Seeding failed')
  process.exit(1)
}
