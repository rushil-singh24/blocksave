import {
  isAllowed,
  METRICS,
  NotAllowed,
  OptedOut,
  type EngagementEvent,
  type EngagementKind,
  type MessagingGateway,
  type OutgoingEvent,
  type Person,
} from '../messaging/types'
import { call, pages, type KlaviyoClient } from './client'
import { ALERT_FLOW, CONFIRM_LIST_NAME, LIST_NAME, NATIVE, SEGMENTS } from './names'

const OURS: Partial<Record<string, EngagementKind>> = {
  [METRICS.dealViewed]: 'viewed',
  [METRICS.dealJoined]: 'joined',
  [METRICS.flyerScanned]: 'scanned',
}

/** What Klaviyo stores about a person. There is no street address here, and there must never be one. */
export function profileFor(person: Person) {
  return {
    externalId: person.id,
    // Simulated people never carry an address, so no flow can email them.
    ...(person.email && !person.isSimulated ? { email: person.email } : {}),
    firstName: person.name.split(' ')[0]!,
    properties: {
      area_id: person.areaId,
      area_label: person.areaLabel,
      services: person.services,
      signup_source: person.signupSource,
      is_simulated: person.isSimulated,
    },
  }
}

export function eventBody(event: OutgoingEvent) {
  return {
    data: {
      type: 'event' as const,
      attributes: {
        uniqueId: event.id,
        time: event.occurredAt,
        // Past activity is recorded without starting any flow.
        backfill: event.id.startsWith('seed:'),
        properties: {
          ...event.properties,
          deal_id: event.dealId ?? event.properties.deal_id,
          is_simulated: event.person.isSimulated,
        },
        metric: { data: { type: 'metric' as const, attributes: { name: event.metric } } },
        profile: { data: { type: 'profile' as const, attributes: profileFor(event.person) } },
      },
    },
  }
}

export interface RawEvent {
  id: string
  metric: string
  homeownerId: string
  properties: Record<string, unknown>
  occurredAt: Date
}

/** The block a link in our emails points to. */
function slugIn(url: unknown): string | undefined {
  if (typeof url !== 'string' || !URL.canParse(url)) return undefined
  return new URL(url).pathname.match(/^\/d\/([^/]+)$/)?.[1]
}

/** Sorts Klaviyo's event stream into engagement. `events` must be oldest first. */
export function toEngagement(events: RawEvent[], alertFlowId: string | null): EngagementEvent[] {
  // A received or opened email does not name our deal, so it belongs to the last deal that person heard about. A click names it in its link.
  const lastDeal = new Map<string, string>()
  const result: EngagementEvent[] = []
  for (const e of events) {
    const own = typeof e.properties.deal_id === 'string' ? e.properties.deal_id : null
    if (own) lastDeal.set(e.homeownerId, own)
    const dealId = own ?? lastDeal.get(e.homeownerId) ?? null
    const id = typeof e.properties.$event_id === 'string' && own ? e.properties.$event_id : e.id
    const add = (kind: EngagementKind, over: Partial<EngagementEvent> = {}) =>
      result.push({
        id,
        kind,
        homeownerId: e.homeownerId,
        dealId,
        channel: 'email',
        occurredAt: e.occurredAt,
        ...over,
      })

    const ours = OURS[e.metric]
    if (ours)
      add(ours, { channel: (e.properties.source as EngagementEvent['channel'] | undefined) ?? 'link' })
    // A simulated person has no inbox, so for them the alert itself stands in for a received email.
    else if (e.metric === METRICS.crewNearby && e.properties.is_simulated === true) add('received')
    else if (e.metric === NATIVE.received && alertFlowId && e.properties.$flow === alertFlowId)
      add('received')
    else if (e.metric === NATIVE.opened) add('opened')
    // Email scanners open every link, and Klaviyo marks them.
    else if (e.metric === NATIVE.clicked && e.properties['Bot Click'] !== true)
      add('clicked', { dealId: null, dealSlug: slugIn(e.properties.URL) })
  }
  return result
}

const hasOptedOut = (marketing?: { consent?: string; suppression?: unknown[] | null } | null) =>
  marketing?.consent === 'UNSUBSCRIBED' || !!marketing?.suppression?.length

export function klaviyoGateway(client: KlaviyoClient, allowlist: readonly string[]): MessagingGateway {
  /** The one gate every address passes before Klaviyo hears about it. */
  const guard = (person: Person) => {
    if (person.email && !person.isSimulated && !isAllowed(person.email, allowlist)) throw new NotAllowed()
  }

  const found = new Map<string, string>()
  const idOf = async (name: string, load: () => Promise<{ body: { data: { id?: string }[] } }>) => {
    const known = found.get(name)
    if (known) return known
    const id = (await call(load)).body.data[0]?.id
    if (id) found.set(name, id)
    return id ?? null
  }
  const required = async (...args: Parameters<typeof idOf>) => {
    const id = await idOf(...args)
    if (!id) throw new Error(`"${args[0]}" is missing in Klaviyo. Run: pnpm klaviyo:setup`)
    return id
  }
  const named = (name: string) => ({ filter: `equals(name,"${name}")` })
  const listId = (name: string) => required(name, () => client.lists.getLists(named(name)))

  const members = async (name: string) => {
    const id = await required(name, () => client.segments.getSegments(named(name)))
    const people = new Set<string>()
    for await (const page of pages((pageCursor) =>
      client.segments.getProfilesForSegment(id, {
        fieldsProfile: ['external_id'],
        pageSize: 100,
        pageCursor,
      }),
    )) {
      for (const p of page.data) if (p.attributes.externalId) people.add(p.attributes.externalId)
    }
    return people
  }

  /** The list decides what happens: at once, or after a double opt-in email. */
  /** Newest first. Two profiles can share an email when their ids differ. */
  const profilesWith = async (email: string) =>
    (
      await call(() =>
        client.profiles.getProfiles({
          filter: `equals(email,${JSON.stringify(email)})`,
          additionalFieldsProfile: ['subscriptions'],
          fieldsProfile: ['external_id'],
          sort: '-created',
        }),
      )
    ).body.data
  const addTo = async (
    listName: string,
    person: Person,
    email: string,
    known: Awaited<ReturnType<typeof profilesWith>>,
  ) => {
    const list = await listId(listName)
    // Someone Klaviyo already knows under another id keeps that profile. Otherwise our id would start a second one.
    const theirs = known.some((p) => p.attributes.externalId === person.id) ? undefined : known[0]?.id
    if (theirs)
      await call(() =>
        client.profiles.updateProfile(theirs, {
          data: { type: 'profile', id: theirs, attributes: { externalId: person.id } },
        }),
      )
    // The subscribe call cannot carry our id or neighborhood, so the profile is saved first.
    await call(() =>
      client.profiles.createOrUpdateProfile({ data: { type: 'profile', attributes: profileFor(person) } }),
    )
    await call(() =>
      client.profiles.bulkSubscribeProfiles({
        data: {
          type: 'profile-subscription-bulk-create-job',
          attributes: {
            customSource: 'BlockSave consent box',
            profiles: {
              data: [
                {
                  type: 'profile',
                  attributes: { email, subscriptions: { email: { marketing: { consent: 'SUBSCRIBED' } } } },
                },
              ],
            },
          },
          relationships: { list: { data: { type: 'list', id: list } } },
        },
      }),
    )
  }

  return {
    mode: 'live',
    async send(event) {
      guard(event.person)
      await call(() => client.events.createEvent(eventBody(event)))
    },
    async readEngagement(since) {
      const alertFlowId = await idOf(ALERT_FLOW, () => client.flows.getFlows(named(ALERT_FLOW)))
      const raw: RawEvent[] = []
      // Klaviyo cannot filter this endpoint by a custom metric, so one stream is read and sorted here.
      const filter = since.getTime() > 0 ? `greater-or-equal(datetime,${since.toISOString()})` : undefined
      for await (const page of pages((pageCursor) =>
        client.events.getEvents({
          filter,
          sort: 'datetime',
          include: ['metric', 'profile'],
          fieldsMetric: ['name'],
          fieldsProfile: ['external_id'],
          pageSize: 1000,
          pageCursor,
        }),
      )) {
        const names = new Map<string, string>()
        for (const item of page.included ?? []) {
          const { type, id, attributes } = item as {
            type: string
            id: string
            attributes?: { name?: string | null; externalId?: string | null }
          }
          names.set(`${type}:${id}`, (type === 'metric' ? attributes?.name : attributes?.externalId) ?? '')
        }
        for (const e of page.data) {
          const homeownerId = names.get(`profile:${e.relationships?.profile?.data?.id}`)
          const metric = names.get(`metric:${e.relationships?.metric?.data?.id}`)
          if (homeownerId && metric && e.attributes.datetime)
            raw.push({
              id: e.id,
              metric,
              homeownerId,
              properties: (e.attributes.eventProperties ?? {}) as Record<string, unknown>,
              occurredAt: new Date(e.attributes.datetime),
            })
        }
      }
      return toEngagement(raw, alertFlowId)
    },
    async readSegments() {
      const [fatigued, engaged] = await Promise.all([members(SEGMENTS.fatigued), members(SEGMENTS.engaged)])
      return { fatigued, engaged }
    },
    async readConsent() {
      const optedOut = new Set<string>(),
        confirmed = new Map<string, Date>()
      for await (const page of pages((pageCursor) =>
        client.profiles.getProfiles({
          additionalFieldsProfile: ['subscriptions'],
          fieldsProfile: ['external_id'],
          pageSize: 100,
          pageCursor,
        }),
      )) {
        for (const {
          attributes: { externalId, subscriptions },
        } of page.data) {
          const marketing = subscriptions?.email?.marketing
          if (!externalId || !marketing) continue
          if (hasOptedOut(marketing)) optedOut.add(externalId)
          else if (marketing.consent === 'SUBSCRIBED' && marketing.doubleOptin && marketing.consentTimestamp)
            confirmed.set(externalId, new Date(marketing.consentTimestamp))
        }
      }
      return { optedOut, confirmed }
    },
    async subscribe(person) {
      guard(person)
      if (!person.email || person.isSimulated) return
      const known = await profilesWith(person.email)
      if (known.some((p) => hasOptedOut(p.attributes.subscriptions?.email?.marketing))) throw new OptedOut()
      await addTo(LIST_NAME, person, person.email, known)
    },
    async askToConfirm(person) {
      guard(person)
      if (person.email && !person.isSimulated)
        await addTo(CONFIRM_LIST_NAME, person, person.email, await profilesWith(person.email))
    },
    async unsubscribe(person) {
      if (!person.email || person.isSimulated) return
      const { email } = person
      const list = await listId(LIST_NAME)
      await call(() =>
        client.profiles.bulkUnsubscribeProfiles({
          data: {
            type: 'profile-subscription-bulk-delete-job',
            attributes: {
              profiles: {
                data: [
                  {
                    type: 'profile',
                    attributes: {
                      email,
                      subscriptions: { email: { marketing: { consent: 'UNSUBSCRIBED' } } },
                    },
                  },
                ],
              },
            },
            relationships: { list: { data: { type: 'list', id: list } } },
          },
        }),
      )
    },
  }
}
