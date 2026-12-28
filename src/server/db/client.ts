import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from './schema'

/** Opens a file, or a copy of a database held in memory. */
export function openDatabase(path: string | Buffer) {
  if (typeof path === 'string' && path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const sqlite = new Database(path)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  return drizzle(sqlite, { schema })
}

export type Db = ReturnType<typeof openDatabase>

export function migrateDatabase(db: Db) {
  migrate(db, { migrationsFolder: './drizzle' })
}
