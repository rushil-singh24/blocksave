import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import {
  METRICS,
  NotAllowed,
  OptedOut,
  RetryLater,
  type OutgoingEvent,
  type Person,
} from '../messaging/types'
import { readError, REVISION, type KlaviyoClient } from './client'
import { EMAIL_NAMES, klaviyoEmail, previewEmail } from './emails'
import { klaviyoGateway, profileFor, toEngagement, type RawEvent } from './gateway'

const person = (over: Partial<Person> = {}): Person => ({
  id: 'h1',
  name: 'Dev Raman',
  email: 'dev@allowed.org',
  areaId: 'a1',
  areaLabel: 'Sherbrook Street',
  services: ['gutter-cleaning'],
  signupSource: 'link',
  isSimulated: false,
  ...over,
})
const event = (p: Person): OutgoingEvent => ({
  id: 'crew-nearby:1',
  metric: METRICS.crewNearby,
  person: p,
  dealId: 'd1',
  properties: {},
  occurredAt: new Date(),
})

function fakeClient() {
  const createEvent = vi.fn(async (...args: unknown[]) => ({ args }))
  const bulkSubscribeProfiles = vi.fn(async (...args: unknown[]) => ({ args }))
  const createOrUpdateProfile = vi.fn(async (...args: unknown[]) => ({ args }))
  const bulkUnsubscribeProfiles = vi.fn(async (...args: unknown[]) => ({ args }))
  const getProfiles = vi.fn(async (): Promise<unknown> => ({ body: { data: [], links: {} } }))
  const updateProfile = vi.fn(async (...args: unknown[]) => ({ args }))
  const client = {
    events: { createEvent },
    profiles: {
      getProfiles,
      updateProfile,
      bulkSubscribeProfiles,
      bulkUnsubscribeProfiles,
      createOrUpdateProfile,
    },
    lists: {
      getLists: async ({ filter }: { filter: string }) => ({
        body: { data: [{ id: filter.includes('confirm') ? 'L2' : 'L1' }] },
      }),
    },
  }
  return {
    client: client as unknown as KlaviyoClient,
    getProfiles,
    updateProfile,
    createEvent,
    bulkSubscribeProfiles,
    bulkUnsubscribeProfiles,
    createOrUpdateProfile,
  }
}

describe('who can be emailed', () => {
  it('refuses every address that is not on the allowlist, before calling Klaviyo', async () => {
    const f = fakeClient()
    const gateway = klaviyoGateway(f.client, ['dev@allowed.org'])
    const stranger = person({ email: 'stranger@example.net' })
    await expect(gateway.send(event(stranger))).rejects.toBeInstanceOf(NotAllowed)
    await expect(gateway.subscribe(stranger)).rejects.toBeInstanceOf(NotAllowed)
    expect(
      [f.createEvent, f.bulkSubscribeProfiles, f.createOrUpdateProfile].map((m) => m.mock.calls.length),
    ).toEqual([0, 0, 0])
    await gateway.send(event(person({ email: 'Dev@Allowed.org' })))
    await gateway.subscribe(person())
    expect([f.createEvent, f.bulkSubscribeProfiles].map((m) => m.mock.calls.length)).toEqual([1, 1])
  })
  it('allows nobody when the allowlist is empty', async () => {
    await expect(klaviyoGateway(fakeClient().client, []).send(event(person()))).rejects.toBeInstanceOf(
      NotAllowed,
    )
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
    expect(JSON.stringify(f.bulkUnsubscribeProfiles.mock.calls)).toMatch(
      /"email":"dev@allowed.org".*"UNSUBSCRIBED".*"id":"L1"/,
    )
  })
})

describe('someone Klaviyo already knows by email', () => {
  const known = (...externalIds: (string | null)[]) => ({
    body: {
      data: externalIds.map((externalId, i) => ({ id: `p${i}`, attributes: { externalId } })),
      links: {},
    },
  })
  it('keeps their profile, instead of getting a second one', async () => {
    for (const ask of ['subscribe', 'askToConfirm'] as const) {
      const f = fakeClient()
      f.getProfiles.mockResolvedValue(known('before-a-reset', null))
      await klaviyoGateway(f.client, ['dev@allowed.org'])[ask](person())
      expect(f.updateProfile.mock.calls).toEqual([
        ['p0', { data: { type: 'profile', id: 'p0', attributes: { externalId: person().id } } }],
      ])
      expect(f.updateProfile.mock.invocationCallOrder[0]).toBeLessThan(
        f.createOrUpdateProfile.mock.invocationCallOrder[0]!,
      )
    }
  })
  it('changes nothing when one of their profiles is already ours, or there is none', async () => {
    for (const found of [known('before-a-reset', person().id), known()]) {
      const f = fakeClient()
      f.getProfiles.mockResolvedValue(found)
      await klaviyoGateway(f.client, ['dev@allowed.org']).subscribe(person())
      expect([f.updateProfile, f.bulkSubscribeProfiles].map((m) => m.mock.calls.length)).toEqual([0, 1])
    }
  })
})

describe('someone who unsubscribed', () => {
  const profile = (marketing: object) => ({
    body: {
      data: [{ id: 'p', attributes: { externalId: 'h1', subscriptions: { email: { marketing } } } }],
      links: {},
    },
  })
  it('is never subscribed directly', async () => {
    for (const marketing of [
      { consent: 'UNSUBSCRIBED' },
      { consent: 'SUBSCRIBED', suppression: [{ reason: 'USER_SUPPRESSED' }] },
    ]) {
      const f = fakeClient()
      f.getProfiles.mockResolvedValue(profile(marketing))
      await expect(klaviyoGateway(f.client, ['dev@allowed.org']).subscribe(person())).rejects.toBeInstanceOf(
        OptedOut,
      )
      expect(f.bulkSubscribeProfiles).not.toHaveBeenCalled()
    }
  })
  it('is asked through the double opt-in list, and only if on the allowlist', async () => {
    const f = fakeClient()
    await klaviyoGateway(f.client, ['dev@allowed.org']).askToConfirm(person())
    expect(JSON.stringify(f.bulkSubscribeProfiles.mock.calls)).toContain('"id":"L2"')
    await expect(klaviyoGateway(f.client, []).askToConfirm(person())).rejects.toBeInstanceOf(NotAllowed)
    expect(f.bulkSubscribeProfiles).toHaveBeenCalledTimes(1)
  })
  it('counts as confirmed only after a real double opt-in', async () => {
    const f = fakeClient(),
      at = '2026-12-27T10:00:00Z'
    const read = async (marketing: object) => {
      f.getProfiles.mockResolvedValue(profile(marketing))
      return klaviyoGateway(f.client, []).readConsent()
    }
    expect(
      (await read({ consent: 'SUBSCRIBED', doubleOptin: true, consentTimestamp: at })).confirmed.get('h1'),
    ).toEqual(new Date(at))
    expect(
      (await read({ consent: 'SUBSCRIBED', doubleOptin: false, consentTimestamp: at })).confirmed.size,
    ).toBe(0)
    expect(await read({ consent: 'UNSUBSCRIBED', doubleOptin: true, consentTimestamp: at })).toEqual({
      optedOut: new Set(['h1']),
      confirmed: new Map(),
    })
  })
})

describe('what Klaviyo receives', () => {
  it('holds no street address or surname', () => {
    expect(Object.keys(profileFor(person())).sort()).toEqual([
      'email',
      'externalId',
      'firstName',
      'properties',
    ])
    expect(Object.keys(profileFor(person()).properties).sort()).toEqual([
      'area_id',
      'area_label',
      'is_simulated',
      'services',
      'signup_source',
    ])
    expect(profileFor(person()).firstName).toBe('Dev')
  })
  it('uses the revision we wrote down', () => {
    const sdk = createRequire(import.meta.url)
      .resolve('klaviyo-api')
      .replace(/api\.js$/, 'api/apis.js')
    expect(readFileSync(sdk, 'utf8')).toContain(`revision = "${REVISION}"`)
  })
})

describe('errors', () => {
  const http = (status: number, headers = {}) =>
    Object.assign(new Error('x'), {
      isAxiosError: true,
      config: { headers: { Authorization: 'Klaviyo-API-Key pk_secret' } },
      response: { status, headers, data: { errors: [{ detail: 'Nope' }] } },
    })
  it('retries rate limits, outages and server errors only', () => {
    expect(readError(http(429, { 'retry-after': '7' }))).toMatchObject({ afterMs: 7000 })
    expect(readError(http(503))).toBeInstanceOf(RetryLater)
    expect(readError(Object.assign(new Error('timeout'), { isAxiosError: true }))).toBeInstanceOf(RetryLater)
    expect(readError(http(400))).not.toBeInstanceOf(RetryLater)
  })
  it('never carries the key', () => {
    expect(JSON.stringify(readError(http(400)), ['message', 'stack', 'config', 'cause'])).not.toContain(
      'pk_secret',
    )
  })
})

describe('reading engagement', () => {
  const raw = (id: string, metric: string, properties = {}, homeownerId = 'h1'): RawEvent => ({
    id,
    metric,
    homeownerId,
    properties,
    occurredAt: new Date(),
  })
  const link = (slug: string) => ({
    URL: `http://localhost:3000/d/${slug}?via=email&h=abc`,
    'Bot Click': false,
  })
  it('ties a received alert to the block that person was just told about', () => {
    const found = toEngagement(
      [
        raw('1', METRICS.crewNearby, { deal_id: 'd1' }),
        raw('2', 'Received Email', { $flow: 'F' }),
        raw('3', 'Received Email', { $flow: 'other' }),
        raw('4', 'Active on Site'),
      ],
      'F',
    )
    expect(found.map((e) => [e.kind, e.dealId])).toEqual([['received', 'd1']])
  })
  it('credits a click to the block in the link, not to the latest alert', () => {
    const found = toEngagement(
      [
        raw('1', METRICS.crewNearby, { deal_id: 'd1' }),
        raw('2', METRICS.crewNearby, { deal_id: 'd2' }),
        raw('3', 'Clicked Email', link('first-street-1a')),
      ],
      'F',
    )
    expect(found).toMatchObject([
      { kind: 'clicked', dealId: null, dealSlug: 'first-street-1a', channel: 'email' },
    ])
  })
  it('credits no block for a click on any other link', () => {
    const found = toEngagement(
      [
        raw('1', METRICS.crewNearby, { deal_id: 'd1' }),
        raw('2', 'Clicked Email', { URL: 'https://example.org/unsubscribe' }),
        raw('3', 'Clicked Email', { URL: 'not a link' }),
      ],
      'F',
    )
    expect(found.map((e) => [e.dealId, e.dealSlug])).toEqual([
      [null, undefined],
      [null, undefined],
    ])
  })
  it('ignores clicks made by email scanners', () => {
    expect(
      toEngagement([raw('1', 'Clicked Email', { ...link('first-street-1a'), 'Bot Click': true })], 'F'),
    ).toEqual([])
  })
  it('counts the alert itself for simulated people, and keeps our own event ids', () => {
    const found = toEngagement(
      [
        raw('1', METRICS.crewNearby, { deal_id: 'd1', is_simulated: true, $event_id: 'crew-nearby:9' }),
        raw('2', METRICS.dealJoined, { deal_id: 'd1', source: 'flyer', $event_id: 'deal-joined:9' }),
      ],
      'F',
    )
    expect(found.map((e) => [e.id, e.kind, e.channel])).toEqual([
      ['crew-nearby:9', 'received', 'email'],
      ['deal-joined:9', 'joined', 'flyer'],
    ])
  })
})

describe('emails', () => {
  it('fills every slot in the preview, escapes names and leaves no template tags', () => {
    const street = [
      { home: 1, joined: true, current: true, label: '$189' },
      { home: 2, joined: false, current: false, label: '' },
    ]
    for (const name of EMAIL_NAMES) {
      const mail = previewEmail(name, {
        business: '<b>Bad</b> & Co',
        street,
        area_label: 'Sherbrook Street',
        link: 'http://localhost/d/x?a=1&b=2',
      })!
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
