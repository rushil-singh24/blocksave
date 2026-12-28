import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { METRICS, NotAllowed, RetryLater, type OutgoingEvent, type Person } from '../messaging/types'
import { readError, REVISION, type KlaviyoClient } from './client'
import { EMAIL_NAMES, klaviyoEmail, previewEmail } from './emails'
import { klaviyoGateway, profileFor, toEngagement, type RawEvent } from './gateway'

const person = (over: Partial<Person> = {}): Person => ({ id: 'h1', name: 'Dev Raman', email: 'dev@allowed.org', areaId: 'a1', areaLabel: 'Sherbrook Street', services: ['gutter-cleaning'], signupSource: 'link', isSimulated: false, ...over })
const event = (p: Person): OutgoingEvent => ({ id: 'crew-nearby:1', metric: METRICS.crewNearby, person: p, dealId: 'd1', properties: {}, occurredAt: new Date() })

function fakeClient() {
  const createEvent = vi.fn(async (...args: unknown[]) => ({ args }))
  const bulkSubscribeProfiles = vi.fn(async (...args: unknown[]) => ({ args }))
  const createOrUpdateProfile = vi.fn(async (...args: unknown[]) => ({ args }))
  const bulkUnsubscribeProfiles = vi.fn(async (...args: unknown[]) => ({ args }))
  const client = { events: { createEvent }, profiles: { bulkSubscribeProfiles, bulkUnsubscribeProfiles, createOrUpdateProfile }, lists: { getLists: async () => ({ body: { data: [{ id: 'L1' }] } }) } }
  return { client: client as unknown as KlaviyoClient, createEvent, bulkSubscribeProfiles, bulkUnsubscribeProfiles, createOrUpdateProfile }
}

describe('who can be emailed', () => {
  it('refuses every address that is not on the allowlist, before calling Klaviyo', async () => {
    const f = fakeClient()
    const gateway = klaviyoGateway(f.client, ['dev@allowed.org'])
    const stranger = person({ email: 'stranger@example.net' })
    await expect(gateway.send(event(stranger))).rejects.toBeInstanceOf(NotAllowed)
    await expect(gateway.subscribe(stranger)).rejects.toBeInstanceOf(NotAllowed)
    expect([f.createEvent, f.bulkSubscribeProfiles, f.createOrUpdateProfile].map((m) => m.mock.calls.length)).toEqual([0, 0, 0])
    await gateway.send(event(person({ email: 'Dev@Allowed.org' })))
    await gateway.subscribe(person())
    expect([f.createEvent, f.bulkSubscribeProfiles].map((m) => m.mock.calls.length)).toEqual([1, 1])
  })
  it('allows nobody when the allowlist is empty', async () => {
    await expect(klaviyoGateway(fakeClient().client, []).send(event(person()))).rejects.toBeInstanceOf(NotAllowed)
  })
  it('never gives Klaviyo an email for a simulated person, and never subscribes one', async () => {
    const f = fakeClient()
    const gateway = klaviyoGateway(f.client, [])
    const priya = person({ email: 'priya@demo.test', isSimulated: true })
    await gateway.send(event(priya))
    await gateway.subscribe(priya)
    expect(JSON.stringify(f.createEvent.mock.calls)).not.toContain('priya@demo.test')
    expect(f.bulkSubscribeProfiles).not.toHaveBeenCalled()
  })
  it('passes on a stop even for someone no longer on the allowlist, but not for a simulated person', async () => {
    const f = fakeClient()
    const gateway = klaviyoGateway(f.client, [])
    await gateway.unsubscribe(person({ email: 'priya@demo.test', isSimulated: true }))
    expect(f.bulkUnsubscribeProfiles).not.toHaveBeenCalled()
    await gateway.unsubscribe(person())
    expect(JSON.stringify(f.bulkUnsubscribeProfiles.mock.calls)).toMatch(/"email":"dev@allowed.org".*"UNSUBSCRIBED".*"id":"L1"/)
  })
})

describe('what Klaviyo receives', () => {
  it('holds no street address or surname', () => {
    expect(Object.keys(profileFor(person())).sort()).toEqual(['email', 'externalId', 'firstName', 'properties'])
    expect(Object.keys(profileFor(person()).properties).sort()).toEqual(['area_id', 'area_label', 'is_simulated', 'services', 'signup_source'])
    expect(profileFor(person()).firstName).toBe('Dev')
  })
  it('uses the revision we wrote down', () => {
    const sdk = createRequire(import.meta.url).resolve('klaviyo-api').replace(/api\.js$/, 'api/apis.js')
    expect(readFileSync(sdk, 'utf8')).toContain(`revision = "${REVISION}"`)
  })
})

describe('errors', () => {
  const http = (status: number, headers = {}) => Object.assign(new Error('x'), { isAxiosError: true, config: { headers: { Authorization: 'Klaviyo-API-Key pk_secret' } }, response: { status, headers, data: { errors: [{ detail: 'Nope' }] } } })
  it('retries rate limits, outages and server errors only', () => {
    expect(readError(http(429, { 'retry-after': '7' }))).toMatchObject({ afterMs: 7000 })
    expect(readError(http(503))).toBeInstanceOf(RetryLater)
    expect(readError(Object.assign(new Error('timeout'), { isAxiosError: true }))).toBeInstanceOf(RetryLater)
    expect(readError(http(400))).not.toBeInstanceOf(RetryLater)
  })
  it('never carries the key', () => {
    expect(JSON.stringify(readError(http(400)), ['message', 'stack', 'config', 'cause'])).not.toContain('pk_secret')
  })
})

describe('reading engagement', () => {
  const raw = (id: string, metric: string, properties = {}, homeownerId = 'h1'): RawEvent => ({ id, metric, homeownerId, properties, occurredAt: new Date() })
  it('ties Klaviyo’s email events to the last deal that person heard about', () => {
    const found = toEngagement([
      raw('1', METRICS.crewNearby, { deal_id: 'd1' }), raw('2', 'Received Email', { $flow: 'F' }), raw('3', 'Clicked Email'),
      raw('4', 'Received Email', { $flow: 'other' }), raw('5', 'Active on Site'),
    ], 'F')
    expect(found.map((e) => [e.kind, e.dealId])).toEqual([['received', 'd1'], ['clicked', 'd1']])
  })
  it('counts a click in a reminder as a response to that block, and never as another alert', () => {
    const found = toEngagement([
      raw('1', METRICS.crewNearby, { deal_id: 'd1' }), raw('2', METRICS.crewNearby, { deal_id: 'd2' }),
      raw('3', METRICS.closingSoon, { deal_id: 'd1', is_simulated: true }), raw('4', 'Received Email', { $flow: 'reminder flow' }), raw('5', 'Clicked Email', { $flow: 'reminder flow' }),
    ], 'F')
    expect(found.map((e) => [e.kind, e.dealId, e.channel])).toEqual([['clicked', 'd1', 'email']])
  })
  it('counts the alert itself for simulated people, and keeps our own event ids', () => {
    const found = toEngagement([
      raw('1', METRICS.crewNearby, { deal_id: 'd1', is_simulated: true, $event_id: 'crew-nearby:9' }),
      raw('2', METRICS.dealJoined, { deal_id: 'd1', source: 'flyer', $event_id: 'deal-joined:9' }),
    ], 'F')
    expect(found.map((e) => [e.id, e.kind, e.channel])).toEqual([['crew-nearby:9', 'received', 'email'], ['deal-joined:9', 'joined', 'flyer']])
  })
})

describe('emails', () => {
  it('fills every slot in the preview, escapes names and leaves no template tags', () => {
    const street = [{ home: 1, joined: true, current: true, label: '$189' }, { home: 2, joined: false, current: false, label: '' }]
    for (const name of EMAIL_NAMES) {
      const mail = previewEmail(name, { business: '<b>Bad</b> & Co', street, area_label: 'Sherbrook Street', link: 'http://localhost/d/x?a=1&b=2' })!
      expect(mail.html).not.toMatch(/\{\{|\{%|<b>Bad/)
      const stored = klaviyoEmail(name).html
      expect(stored).toContain('{% unsubscribe_link %}')
      expect(stored.replaceAll('{% unsubscribe_link %}', '')).not.toMatch(/<[^>]*\{%[^<]*>/) // Klaviyo breaks conditions inside a tag
    }
    expect(EMAIL_NAMES).toHaveLength(7)
    expect(previewEmail(METRICS.jobCompleted, { email_ok: false })).toBeNull()
    expect(previewEmail(METRICS.dealJoined, { email_ok: false })).toBeNull()
    expect(previewEmail(METRICS.dealViewed, {})).toBeNull()
  })
  it('spells out the link to share, in the plain text version too', () => {
    const { html, text } = klaviyoEmail(METRICS.jobCompleted)
    expect(html).toContain('<a href="{{ event.share_link|escape }}"')
    expect(text).toContain('{{ event.share_link }}')
    expect(previewEmail(METRICS.jobCompleted, { share_link: '"><script>' })!.html).not.toContain('<script>')
  })
})
