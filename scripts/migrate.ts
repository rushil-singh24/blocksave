import { existsSync } from 'node:fs'
import { parseEnv } from '../src/server/env-schema'
import { migrateDatabase, openDatabase } from '../src/server/db/client'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { databasePath } = parseEnv(process.env)
migrateDatabase(openDatabase(databasePath))
console.log(`Database ready at ${databasePath}`)
