import {
  isAllowed, METRICS, NotAllowed, type EngagementEvent, type EngagementKind, type MessagingGateway, type OutgoingEvent, type Person,
} from '../messaging/types'
import { call, pages, type KlaviyoClient } from './client'
import { ALERT_FLOW, LIST_NAME, NATIVE, SEGMENTS } from './names'

const OURS: Partial<Record<string, EngagementKind>> = {
  [METRICS.dealViewed]: 'viewed', [METRICS.dealJoined]: 'joined', [METRICS.flyerScanned]: 'scanned',
}

/** What Klaviyo stores about a person. There is no street address here, and there must never be one. */
export function profileFor(person: Person) {
  return {
    externalId: person.id,
    // Simulated people never carry an address, so no flow can email them.
    ...(person.email && !person.isSimulated ? { email: person.email } : {}),
    firstName: person.name.split(' ')[0]!,
    properties: {
      area_id: person.areaId, area_label: person.areaLabel, services: person.services, signup_source: person.signupSource, is_simulated: person.isSimulated,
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
        properties: { ...event.properties, deal_id: event.dealId ?? event.properties.deal_id, is_simulated: event.person.isSimulated },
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

/** Sorts Klaviyo's event stream into engagement. `events` must be oldest first. */
export function toEngagement(events: RawEvent[], alertFlowId: string | null): EngagementEvent[] {
  // Klaviyo's email events do not name our deal, so they belong to the last deal that person heard about.
  const lastDeal = new Map<string, string>()
  const result: EngagementEvent[] = []
  for (const e of events) {
    const own = typeof e.properties.deal_id === 'string' ? e.properties.deal_id : null
    if (own) lastDeal.set(e.homeownerId, own)
    const dealId = own ?? lastDeal.get(e.homeownerId) ?? null
    const id = typeof e.properties.$event_id === 'string' && own ? e.properties.$event_id : e.id
    const add = (kind: EngagementKind, channel: EngagementEvent['channel'] = 'email') => result.push({ id, kind, homeownerId: e.homeownerId, dealId, channel, occurredAt: e.occurredAt })

    const ours = OURS[e.metric]
    if (ours) add(ours, (e.properties.source as EngagementEvent['channel'] | undefined) ?? 'link')
    // A simulated person has no inbox, so for them the alert itself stands in for a received email.
    else if (e.metric === METRICS.crewNearby && e.properties.is_simulated === true) add('received')
    else if (e.metric === NATIVE.received && alertFlowId && e.properties.$flow === alertFlowId) add('received')
    else if (e.metric === NATIVE.opened) add('opened')
    else if (e.metric === NATIVE.clicked) add('clicked')
  }
  return result
}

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
  const listId = () => required(LIST_NAME, () => client.lists.getLists(named(LIST_NAME)))

  const members = async (name: string) => {
    const id = await required(name, () => client.segments.getSegments(named(name)))
    const people = new Set<string>()
    for await (const page of pages((pageCursor) => client.segments.getProfilesForSegment(id, { fieldsProfile: ['external_id'], pageSize: 100, pageCursor }))) {
      for (const p of page.data) if (p.attributes.externalId) people.add(p.attributes.externalId)
    }
    return people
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
      for await (const page of pages((pageCursor) => client.events.getEvents({
        filter, sort: 'datetime', include: ['metric', 'profile'], fieldsMetric: ['name'], fieldsProfile: ['external_id'], pageSize: 1000, pageCursor,
      }))) {
        const names = new Map<string, string>()
        for (const item of page.included ?? []) {
          const { type, id, attributes } = item as { type: string; id: string; attributes?: { name?: string | null; externalId?: string | null } }
          names.set(`${type}:${id}`, (type === 'metric' ? attributes?.name : attributes?.externalId) ?? '')
        }
        for (const e of page.data) {
          const homeownerId = names.get(`profile:${e.relationships?.profile?.data?.id}`)
          const metric = names.get(`metric:${e.relationships?.metric?.data?.id}`)
          if (homeownerId && metric && e.attributes.datetime) raw.push({ id: e.id, metric, homeownerId, properties: (e.attributes.eventProperties ?? {}) as Record<string, unknown>, occurredAt: new Date(e.attributes.datetime) })
        }
      }
      return toEngagement(raw, alertFlowId)
    },
    async readSegments() {
      const [fatigued, engaged] = await Promise.all([members(SEGMENTS.fatigued), members(SEGMENTS.engaged)])
      return { fatigued, engaged }
    },
    async readOptedOut() {
      const out = new Set<string>()
      for await (const page of pages((pageCursor) => client.profiles.getProfiles({ additionalFieldsProfile: ['subscriptions'], fieldsProfile: ['external_id'], pageSize: 100, pageCursor }))) {
        for (const p of page.data) {
          const marketing = p.attributes.subscriptions?.email?.marketing
          if (p.attributes.externalId && (marketing?.consent === 'UNSUBSCRIBED' || marketing?.suppression?.length)) out.add(p.attributes.externalId)
        }
      }
      return out
    },
    async subscribe(person) {
      guard(person)
      if (!person.email || person.isSimulated) return
      const { email } = person
      const list = await listId()
      // The subscribe call cannot carry our id or neighborhood, so the profile is saved first.
      await call(() => client.profiles.createOrUpdateProfile({ data: { type: 'profile', attributes: profileFor(person) } }))
      await call(() => client.profiles.bulkSubscribeProfiles({
        data: {
          type: 'profile-subscription-bulk-create-job',
          attributes: { customSource: 'BlockSave consent box', profiles: { data: [{ type: 'profile', attributes: { email, subscriptions: { email: { marketing: { consent: 'SUBSCRIBED' } } } } }] } },
          relationships: { list: { data: { type: 'list', id: list } } },
        },
      }))
    },
    async unsubscribe(person) {
      if (!person.email || person.isSimulated) return
      const { email } = person
      const list = await listId()
      await call(() => client.profiles.bulkUnsubscribeProfiles({
        data: {
          type: 'profile-subscription-bulk-delete-job',
          attributes: { profiles: { data: [{ type: 'profile', attributes: { email, subscriptions: { email: { marketing: { consent: 'UNSUBSCRIBED' } } } } }] } },
          relationships: { list: { data: { type: 'list', id: list } } },
        },
      }))
    },
  }
}
