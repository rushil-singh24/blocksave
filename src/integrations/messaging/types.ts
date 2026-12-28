export const METRICS = {
  crewNearby: 'Crew Nearby',
  dealViewed: 'Deal Viewed',
  flyerScanned: 'Flyer Scanned',
  dealJoined: 'Deal Joined',
  priceDropped: 'Price Dropped',
  dealConfirmed: 'Deal Confirmed',
  dealNotFilled: 'Deal Not Filled',
  closingSoon: 'Closing Soon',
  jobCompleted: 'Job Completed',
} as const

export type Metric = (typeof METRICS)[keyof typeof METRICS]

/** Not a Klaviyo metric. It holds a consent request in the outbox, ahead of that person's events. */
export const SUBSCRIBE = 'Subscribe'
/** The opposite request. For one person, only the newest of the two is ever acted on. */
export const UNSUBSCRIBE = 'Unsubscribe'

export interface Person {
  /** Our homeowner id, which is the Klaviyo external_id. */
  id: string
  name: string
  email: string | null
  areaId: string
  areaLabel: string
  services: string[]
  signupSource: string
  isSimulated: boolean
}

export interface OutgoingEvent {
  /** Sent as Klaviyo's unique_id, so a retry never creates a second event. */
  id: string
  metric: Metric
  person: Person
  dealId: string | null
  properties: Record<string, unknown>
  occurredAt: Date
}

export type EngagementKind = 'received' | 'opened' | 'clicked' | 'viewed' | 'joined' | 'scanned'

export interface EngagementEvent {
  id: string
  kind: EngagementKind
  homeownerId: string
  dealId: string | null
  channel: 'email' | 'flyer' | 'link'
  occurredAt: Date
}

export interface MessagingGateway {
  readonly mode: 'demo' | 'live'
  /** Resolves once the event is accepted. That is not proof an email was sent. */
  send(event: OutgoingEvent): Promise<void>
  /** Events at or after `since`, in any order. The caller removes repeats by id. */
  readEngagement(since: Date): Promise<EngagementEvent[]>
  /** Members of the two segments that change who is alerted and what the owner sees. */
  readSegments(): Promise<{ fatigued: Set<string>; engaged: Set<string> }>
  /** Real people who have unsubscribed through an email since they signed up. */
  readOptedOut(): Promise<Set<string>>
  /** Call only for someone who has just ticked the consent box. It clears earlier unsubscribes. */
  subscribe(person: Person): Promise<void>
  unsubscribe(person: Person): Promise<void>
}

/** The address is not on EMAIL_ALLOWLIST. Never retried. */
export class NotAllowed extends Error {
  constructor() {
    super('Address is not on EMAIL_ALLOWLIST')
  }
}

export const isAllowed = (email: string, allowlist: readonly string[]) => allowlist.includes(email.trim().toLowerCase())

/** Worth trying again later: rate limits, timeouts and server errors. */
export class RetryLater extends Error {
  constructor(message: string, readonly afterMs?: number) {
    super(message)
  }
}
