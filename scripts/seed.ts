import { existsSync } from 'node:fs'
import { count, eq } from 'drizzle-orm'
import { openDatabase, migrateDatabase } from '../src/server/db/client'
import { homeowner } from '../src/server/db/schema'
import { clearDatabase, seedDemo } from '../src/server/demo/seed'
import { parseEnv } from '../src/server/env-schema'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const db = openDatabase(parseEnv(process.env).databasePath)
migrateDatabase(db)

const real = db.select({ n: count() }).from(homeowner).where(eq(homeowner.isSimulated, false)).get()!.n
if (real > 0 && !process.argv.includes('--reset')) {
  console.error(`This database has ${real} people who are not simulated. To delete everything and start over, run: pnpm db:seed --reset`)
  process.exit(1)
}
clearDatabase(db)
const result = await seedDemo(db)
console.log(`Seeded ${result.homeowners} simulated homeowners in ${result.areas} neighborhoods.`)
