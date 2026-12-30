import { METRICS } from '../messaging/types'

/** Setup finds things by these names, so running it twice changes nothing. */
export const LIST_NAME = 'BlockSave homeowners'
/** Double opt-in. Klaviyo emails people on it a link to confirm, and subscribes them only after they click. */
export const CONFIRM_LIST_NAME = 'BlockSave: confirm first'
export const SEGMENTS = {
  fatigued: 'BlockSave: Alert fatigue',
  engaged: 'BlockSave: Engaged neighbors',
} as const
export const flowName = (metric: string) => `BlockSave: ${metric}`
/** Klaviyo's own metrics that we read. */
export const NATIVE = {
  received: 'Received Email',
  opened: 'Opened Email',
  clicked: 'Clicked Email',
} as const
export const ALERT_FLOW = flowName(METRICS.crewNearby)
/** Emails covered by the alerts box. Every other email needs `email_ok`, which comes from the booking box. */
export const ALERT_EMAILS: readonly string[] = [METRICS.crewNearby, METRICS.closingSoon]
