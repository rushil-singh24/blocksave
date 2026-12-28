/** Every tunable number in one place. */
export const DEFAULT_CUSTOMER_SHARE = 0.7

export const RANKING = {
  /** Starting platform averages, used until there is enough real history. */
  priorEngagementRate: 0.2,
  priorJoinRate: 0.3,
  /** Weight of the average, counted in people. Keeps one lucky click from winning. */
  priorWeight: 5,
  /** Alerts needed before the platform's own average replaces the starting one. */
  minAlertsForPlatformRate: 50,
} as const

export const ACTION = {
  /** Fewest sign-ups worth emailing alongside flyers. */
  someSignups: 5,
  /** One-way drive that counts as close enough to try flyers. */
  closeMinutes: 15,
} as const

/** Below this many alerts we say there is not enough data to compare. */
export const MIN_ALERTS_TO_COMPARE = 10
/** Paper gets far fewer responses per piece, so it takes more of it to say as much as 10 alerts. */
export const MIN_FLYERS_TO_COMPARE = 50
/** Below this many sign-ups a business sees "fewer than 5". */
export const PRIVACY_FLOOR = 5
/** Combined totals are shown only when they mix at least this many companies besides the one looking. */
export const MIN_COMPANIES_TO_SHOW = 3

export const DRIVING = {
  milesPerHour: 22,
  /** Streets are longer than a straight line. */
  detourFactor: 1.3,
  /** Parking and unloading at each stop, part of moving between neighbors. */
  minutesPerStop: 2,
} as const

export const ALERT_FATIGUE = { received: 3, days: 60 } as const
export const ENGAGED_DAYS = 90
/** How long the rest of the neighborhood waits after the people who usually respond, and the notice they must still have. */
export const FIRST_LOOK = { waitHours: 24, noticeHours: 24 } as const
/** One reminder about a day before a block closes, but not to someone who only just looked, and not when it is too late to act on. */
export const REMINDER = { hoursBefore: 24, hoursAfterLooking: 6, stopHoursBefore: 2 } as const
export const PAPER = { flyersPerHome: 0.5, step: 25 } as const
/** A joiner can be this far from the middle of the deal's area. */
export const MAX_JOIN_MILES = 1
export const TIME_ZONE = 'America/New_York'

/** `leadDays` is comfortable notice for a suggested day. `minLeadDays` is the least a block needs, so neighbors get at least a day to answer. */
export const PLANNING = { weeks: 8, leadDays: 6, minLeadDays: 2 } as const
/** Neighborhoods offered as extras on one block: at most this far from the main one, and no more than this many to read through. */
export const NEARBY = { driveMinutes: 10, max: 6 } as const
