import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { and, eq } from 'drizzle-orm'
import { afterEach, expect, it } from 'vitest'
import { addDays } from '@/domain/dates'
import { METRICS } from '@/integrations/messaging/types'
import { estimateProvider } from '@/integrations/routing/provider'
import { migrateDatabase, openDatabase } from '../db/client'
import * as s from '../db/schema'
import { seedDemo } from '../demo/seed'
import { activeJoins, publishDeal } from './deals'
import { planningDate } from './insights'
import { joinDeal, type JoinResult } from './joins'

const site = { appUrl: 'http://localhost:3000', authSecret: 'test-secret-that-is-long-enough-for-hmac' }
const worker = fileURLToPath(new URL('./last-spot.worker.ts', import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'blocksave-last-spot-'))
const started: ReturnType<typeof spawn>[] = []
afterEach(() => {
  for (const child of started) child.kill()
  rmSync(folder, { recursive: true, force: true })
})

/** Starts one process. `ready` settles once it has the database open, and `result` once it has tried to join. */
function neighbor(args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, ['--import', 'tsx', worker, ...args], {
    env: { ...process.env, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  started.push(child)
  let out = '',
    errors = ''
  child.stderr.on('data', (chunk) => {
    errors += chunk
  })
  const closed = new Promise<string>((done, fail) =>
    child.on('close', (code) =>
      code === 0 ? done(out) : fail(new Error(`Worker stopped with ${code}: ${errors}`)),
    ),
  )
  const ready = new Promise<void>((done) =>
    child.stdout.on('data', (chunk) => {
      out += chunk
      if (out.includes('ready\n')) done()
    }),
  )
  return {
    ready: Promise.race([ready, closed]),
    go: () => child.stdin.write('go\n'),
    result: closed.then((text) => JSON.parse(text.split('\n')[1]!) as JoinResult),
  }
}

it('gives the last spot to exactly one of 20 separate processes', async () => {
  const file = join(folder, 'test.db')
  const db = openDatabase(file)
  migrateDatabase(db)
  await seedDemo(db)
  const shop = db.select().from(s.business).get()!
  const place = db.select().from(s.area).where(eq(s.area.id, '420031408003')).get()!
  const serviceDate = planningDate(db, shop.id)
  const d = await publishDeal(db, estimateProvider, site, shop, {
    areaId: place.id,
    serviceDate,
    windowStart: '09:00',
    windowEnd: '16:00',
    minHomes: 2,
    maxHomes: 2,
    cutoffDate: addDays(serviceDate, -2),
    customerShare: 0.7,
  })
  expect(joinDeal(db, site, d.id, { homeownerId: 'demo-homeowner-dev' }, 'email').ok).toBe(true)

  const people = Array.from({ length: 20 }, (_, i) =>
    neighbor([file, d.id, place.id, String(i + 1)], { LAT: String(place.lat), LON: String(place.lon) }),
  )
  await Promise.all(people.map((p) => p.ready))
  for (const p of people) p.go()
  const results = await Promise.all(people.map((p) => p.result))

  expect(results.filter((r) => r.ok)).toHaveLength(1)
  expect(results.filter((r) => !r.ok)).toEqual(Array(19).fill({ ok: false, reason: 'full' }))
  expect(activeJoins(db, d.id)).toHaveLength(2)
  expect(
    db
      .select()
      .from(s.outbox)
      .where(and(eq(s.outbox.dealId, d.id), eq(s.outbox.metric, METRICS.dealJoined)))
      .all(),
  ).toHaveLength(2)
  // Nobody who was refused is left behind as a record.
  expect(
    db
      .select()
      .from(s.homeowner)
      .all()
      .filter((h) => h.email?.endsWith('@demo.test')),
  ).toHaveLength(1)
  db.$client.close()
}, 30_000)
