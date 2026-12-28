import type { AsyncLocalStorage } from 'node:async_hooks'
import { migrateDatabase, openDatabase, type Db } from '../db/client'
import { seedDemo } from './seed'

/**
 * The public demo gives every visitor their own copy of the sample data, held in memory and forgotten after two idle hours.
 * scripts/demo-server.mjs says whose request is running. State lives on globalThis because Next bundles this file more than once.
 */
const LIMIT = 80
const IDLE_MS = 2 * 60 * 60_000
/** The sample dates are counted from today, so the starting copy is rebuilt while the server runs. */
const FRESH_MS = 6 * 60 * 60_000

interface Request {
  id: string
  /** Our own upkeep, which does not keep a forgotten copy alive. */
  isUpkeep?: boolean
}

interface Visitor {
  db: Db
  seenAt: number
}
const shared = globalThis as unknown as {
  blocksaveVisitor?: AsyncLocalStorage<Request>
  blocksaveVisitors?: Map<string, Visitor>
  blocksaveSample?: { copy: Buffer; madeAt: number }
}
const visitors = (shared.blocksaveVisitors ??= new Map())

export async function prepareSample(now = Date.now()) {
  if (shared.blocksaveSample && now - shared.blocksaveSample.madeAt < FRESH_MS) return
  const sample = openDatabase(':memory:')
  migrateDatabase(sample)
  await seedDemo(sample, new Date(now))
  shared.blocksaveSample = { copy: sample.$client.serialize(), madeAt: now }
  sample.$client.close()
}

function currentRequest(): Request {
  const request = shared.blocksaveVisitor?.getStore()
  if (!request) throw new Error('The public demo must be started with: pnpm demo:start')
  return request
}
export const visitorId = () => currentRequest().id

function databaseFor({ id, isUpkeep }: Request, now = Date.now()): Db {
  const known = visitors.get(id)
  if (known) {
    if (!isUpkeep) known.seenAt = now
    return known.db
  }
  if (!shared.blocksaveSample) throw new Error('The sample data is not ready yet')
  if (visitors.size >= LIMIT) forget([...visitors].sort(([, a], [, b]) => a.seenAt - b.seenAt)[0]![0])
  const db = openDatabase(shared.blocksaveSample.copy)
  visitors.set(id, { db, seenAt: now })
  return db
}

/** Not closed by hand: a request may still be using it. Memory is freed once nothing does. */
const forget = (id: string) => visitors.delete(id)

/** Acts as the database of whoever is asking. */
export const visitorDb = new Proxy({} as Db, {
  get(_, key) {
    const db = databaseFor(currentRequest())
    const value: unknown = Reflect.get(db, key)
    return typeof value === 'function' ? value.bind(db) : value
  },
})

/** Runs background work once for each visitor, and forgets the ones who left. */
export async function forEachVisitor(work: () => Promise<void>, now = Date.now()) {
  for (const [id, { seenAt }] of [...visitors]) {
    if (now - seenAt > IDLE_MS) forget(id)
    else await shared.blocksaveVisitor?.run({ id, isUpkeep: true }, work)
  }
}
