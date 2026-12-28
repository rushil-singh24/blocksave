import { visitorDb } from '../demo/visitors'
import { env } from '../env'
import { openDatabase, type Db } from './client'

// Next reloads modules in development; keep one connection across reloads.
const store = globalThis as unknown as { blocksaveDb?: Db }

export const db: Db = env.publicDemo ? visitorDb : (store.blocksaveDb ??= openDatabase(env.databasePath))
export * as schema from './schema'
