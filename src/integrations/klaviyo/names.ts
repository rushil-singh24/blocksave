import { METRICS } from '../messaging/types'

/** Setup finds things by these names, so running it twice changes nothing. */
export const LIST_NAME = 'BlockSave homeowners'
export const SEGMENTS = { fatigued: 'BlockSave: Alert fatigue', engaged: 'BlockSave: Engaged neighbors' } as const
export const flowName = (metric: string) => `BlockSave: ${metric}`
/** Klaviyo's own metrics that we read. */
export const NATIVE = { received: 'Received Email', opened: 'Opened Email', clicked: 'Clicked Email' } as const
export const ALERT_FLOW = flowName(METRICS.crewNearby)
