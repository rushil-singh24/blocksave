import { AsyncLocalStorage } from 'node:async_hooks'
import { beforeAll, describe, expect, it } from 'vitest'
import { parseEnv } from '../env-schema'
import { homeowner } from '../db/schema'
import { forEachVisitor, prepareSample, visitorDb, visitorId } from './visitors'

const shared = globalThis as unknown as {
  blocksaveVisitor: AsyncLocalStorage<{ id: string }>
  blocksaveVisitors: Map<string, { seenAt: number }>
}
const as = <T>(id: string, work: () => T) => shared.blocksaveVisitor.run({ id }, work)
const people = () =>
  visitorDb
    .select()
    .from(homeowner)
    .all()
    .filter((h) => h.name !== 'Changed').length

describe('the public demo', () => {
  beforeAll(async () => {
    shared.blocksaveVisitor = new AsyncLocalStorage()
    await prepareSample()
  })

  it('keeps every visitor’s changes to themselves', async () => {
    as('one', () => visitorDb.transaction((tx) => tx.update(homeowner).set({ name: 'Changed' }).run()))
    expect([as('one', people), as('two', people)]).toEqual([0, 60])
    expect(
      await as('one', async () => {
        await new Promise((r) => setTimeout(r, 5))
        return [visitorId(), people()]
      }),
    ).toEqual(['one', 0])
  })

  it('refuses to work without knowing who is asking', () => {
    expect(() => people()).toThrow(/demo:start/)
  })

  it('forgets idle visitors, and its own upkeep does not count as a visit', async () => {
    const seen = shared.blocksaveVisitors.get('two')!.seenAt
    const ran: string[] = []
    await forEachVisitor(async () => {
      ran.push(visitorId())
      people()
    }, seen + 60_000)
    expect([ran.sort(), shared.blocksaveVisitors.get('two')!.seenAt]).toEqual([['one', 'two'], seen])
    await forEachVisitor(async () => {}, seen + 3 * 60 * 60_000)
    expect(shared.blocksaveVisitors.size).toBe(0)
  })

  it('stays small however many people come', () => {
    for (let i = 0; i < 100; i++) as(`crowd-${i}`, people)
    expect(shared.blocksaveVisitors.size).toBe(80)
    expect(shared.blocksaveVisitors.has('crowd-99')).toBe(true)
  })

  it('cannot start with a Klaviyo key', () => {
    expect(() => parseEnv({ PUBLIC_DEMO: '1', KLAVIYO_API_KEY: 'pk_x' })).toThrow(/public demo/)
    expect(
      parseEnv({ PUBLIC_DEMO: '1', APP_URL: 'https://demo.example', AUTH_SECRET: 'x'.repeat(32) }),
    ).toMatchObject({ mode: 'demo', hasDemoTools: true })
    expect(parseEnv({ APP_URL: 'https://demo.example', AUTH_SECRET: 'x'.repeat(32) }).hasDemoTools).toBe(
      false,
    )
  })
})
