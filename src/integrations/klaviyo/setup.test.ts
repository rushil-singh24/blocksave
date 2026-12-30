import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { METRICS } from '../messaging/types'
import type { KlaviyoClient } from './client'
import { EMAIL_NAMES } from './emails'
import { ALERT_EMAILS, NATIVE } from './names'
import { setUpKlaviyo } from './setup'

interface Item {
  id: string
  attributes: Record<string, unknown> & { name: string }
}
type Body = { data: { attributes: Record<string, unknown> & { name: string } } }

/** Just enough of an account to run setup against. */
function fakeAccount() {
  const store = {
    metrics: [] as Item[],
    lists: [] as Item[],
    templates: [] as Item[],
    flows: [] as Item[],
    segments: [] as Item[],
  }
  const add = (kind: keyof typeof store, attributes: Item['attributes']) => {
    const item = { id: `${kind}-${store[kind].length + 1}`, attributes }
    store[kind].push(item)
    return { body: { data: item } }
  }
  const all = (kind: keyof typeof store) => async (query?: { filter?: string }) => ({
    body: {
      data: store[kind].filter((i) => !query?.filter || query.filter.includes(`"${i.attributes.name}"`)),
    },
  })
  for (const name of Object.values(NATIVE)) add('metrics', { name })
  const client = {
    accounts: {
      getAccounts: async () => ({
        body: { data: [{ attributes: { contactInformation: { defaultSenderEmail: 'hello@example.org' } } }] },
      }),
    },
    metrics: { getMetrics: all('metrics') },
    events: {
      createEvent: async (body: {
        data: { attributes: { metric: { data: { attributes: { name: string } } } } }
      }) => add('metrics', { name: body.data.attributes.metric.data.attributes.name }),
    },
    lists: { getLists: all('lists'), createList: async (b: Body) => add('lists', b.data.attributes) },
    segments: {
      getSegments: all('segments'),
      createSegment: async (b: Body) => add('segments', b.data.attributes),
    },
    templates: {
      getTemplates: all('templates'),
      createTemplate: async (b: Body) => add('templates', b.data.attributes),
      getTemplate: async (id: string) => ({ body: { data: store.templates.find((t) => t.id === id) } }),
    },
    flows: {
      getFlows: all('flows'),
      createFlow: async (b: Body) => add('flows', { ...b.data.attributes, status: 'draft' }),
      getFlow: async (id: string) => ({ body: { data: store.flows.find((f) => f.id === id) } }),
    },
  }
  return { client: client as unknown as KlaviyoClient, store }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it('creates everything once, with every flow as a draft', async () => {
  const { client, store } = fakeAccount()
  const run = async () => {
    const done = setUpKlaviyo(client, () => {})
    await vi.runAllTimersAsync()
    await done
  }
  await run()
  const counts = () => Object.values(store).map((items) => items.length)
  expect(counts()).toEqual([9 + 3, 2, 7, 7, 2])
  expect(store.lists.map((l) => l.attributes.optInProcess)).toEqual(['single_opt_in', 'double_opt_in'])
  for (const flow of store.flows) {
    const definition = flow.attributes.definition as {
      triggers: { triggerFilter: unknown }[]
      profileFilter: unknown
      actions: { data: { status: string; message: { name: string } } }[]
    }
    const [action] = definition.actions
    expect(action!.data.status).toBe('draft')
    expect(JSON.stringify(definition.profileFilter)).toContain('"subscribed"')
    // Alerts are chosen by the app. Every other email needs the booking box.
    expect(JSON.stringify(definition.triggers[0]!.triggerFilter).includes('email_ok')).toBe(
      !ALERT_EMAILS.includes(action!.data.message.name),
    )
  }
  expect(EMAIL_NAMES).toEqual(expect.arrayContaining([METRICS.closingSoon, METRICS.jobCompleted]))
  // Only the first alert counts toward alert fatigue, never the reminder.
  const closingSoon = store.metrics.find((m) => m.attributes.name === METRICS.closingSoon)!.id
  expect(JSON.stringify(store.segments)).not.toContain(`"${closingSoon}"`)
  const before = JSON.stringify(store)
  await run()
  expect(JSON.stringify(store)).toBe(before)
})
