export const METRICS = {
  crewNearby: 'Crew Nearby',
  dealViewed: 'Deal Viewed',
  flyerScanned: 'Flyer Scanned',
  dealJoined: 'Deal Joined',
  priceDropped: 'Price Dropped',
  dealConfirmed: 'Deal Confirmed',
  dealNotFilled: 'Deal Not Filled',
  jobCompleted: 'Job Completed',
} as const

export type Metric = (typeof METRICS)[keyof typeof METRICS]

/** Metrics that start an email flow. The allowlist guards these. */
export const EMAIL_METRICS: readonly Metric[] = [
  METRICS.crewNearby, METRICS.dealJoined, METRICS.priceDropped, METRICS.dealConfirmed, METRICS.dealNotFilled,
]

export interface OutgoingEvent {
  /** Sent as Klaviyo's unique_id, so a retry never creates a second event. */
  id: string
  metric: Metric
  person: { id: string; email: string | null; areaId: string; isSimulated: boolean }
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
  /** Homeowners who keep getting alerts and never click. */
  readFatigued(): Promise<Set<string>>
}

/** Worth trying again later: rate limits, timeouts and server errors. */
export class RetryLater extends Error {
  constructor(message: string, readonly afterMs?: number) {
    super(message)
  }
}
