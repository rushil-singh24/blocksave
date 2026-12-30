import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const time = (name: string) => integer(name, { mode: 'timestamp_ms' })
const createdAt = () =>
  time('created_at')
    .notNull()
    .$defaultFn(() => new Date())
const flag = (name: string) => integer(name, { mode: 'boolean' }).notNull().default(false)

export const DEAL_STATES = ['draft', 'open', 'confirmed', 'completed', 'not_filled', 'cancelled'] as const
export const CHANNELS = ['email', 'flyer', 'link'] as const
/** `customer` is a home that booked with the business directly, outside BlockSave. */
export const JOIN_CHANNELS = [...CHANNELS, 'customer'] as const

/* ---------- Accounts (tables owned by Better Auth) ---------- */

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: flag('email_verified'),
  image: text('image'),
  role: text('role', { enum: ['business', 'homeowner'] })
    .notNull()
    .default('homeowner'),
  createdAt: createdAt(),
  updatedAt: time('updated_at')
    .notNull()
    .$defaultFn(() => new Date()),
})

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  expiresAt: time('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: createdAt(),
  updatedAt: time('updated_at').notNull(),
})

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: time('access_token_expires_at'),
  refreshTokenExpiresAt: time('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: time('updated_at').notNull(),
})

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: time('expires_at').notNull(),
  createdAt: createdAt(),
  updatedAt: time('updated_at').notNull(),
})

/* ---------- Places ---------- */

/** A US Census block group. Home counts and location only: no demographic data is stored. */
export const area = sqliteTable('area', {
  id: text('id').primaryKey(), // GEOID
  label: text('label').notNull(),
  homes: integer('homes').notNull(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  /** Average minutes between neighboring homes. */
  hopMinutes: real('hop_minutes').notNull(),
  boundary: text('boundary', { mode: 'json' }).notNull(),
})

export const geocodeCache = sqliteTable('geocode_cache', {
  query: text('query').primaryKey(),
  matchedAddress: text('matched_address').notNull(),
  lat: real('lat').notNull(),
  lon: real('lon').notNull(),
  areaId: text('area_id').notNull(),
  createdAt: createdAt(),
})

export const driveTimeCache = sqliteTable('drive_time_cache', {
  key: text('key').primaryKey(), // provider + rounded endpoints
  minutes: real('minutes').notNull(),
  isEstimate: flag('is_estimate'),
  createdAt: createdAt(),
})

/* ---------- People ---------- */

export const business = sqliteTable(
  'business',
  {
    id: id(),
    ownerId: text('owner_id')
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    service: text('service').notNull(),
    /** What the owner typed when their service is `other`. */
    customService: text('custom_service'),
    basePriceCents: integer('base_price_cents').notNull(),
    lowestPriceCents: integer('lowest_price_cents').notNull(),
    minutesPerJob: integer('minutes_per_job').notNull(),
    /** Work saved on each extra home when jobs are close together, such as unloading once. */
    setupMinutesSaved: integer('setup_minutes_saved').notNull().default(0),
    crewCostPerHourCents: integer('crew_cost_per_hour_cents').notNull(),
    baseAddress: text('base_address').notNull(),
    baseLat: real('base_lat').notNull(),
    baseLon: real('base_lon').notNull(),
    serviceZip: text('service_zip').notNull(),
    serviceRadiusMiles: real('service_radius_miles').notNull(),
    homesPerDay: integer('homes_per_day').notNull(),
    isSimulated: flag('is_simulated'),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'business_price_order',
      sql`${t.lowestPriceCents} > 0 and ${t.lowestPriceCents} <= ${t.basePriceCents}`,
    ),
  ],
)

/** `id` is the Klaviyo external_id. The street address never leaves this database. */
export const homeowner = sqliteTable(
  'homeowner',
  {
    id: id(),
    userId: text('user_id')
      .unique()
      .references(() => user.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    /** Null for simulated people, so they cannot be emailed. */
    email: text('email').unique(),
    address: text('address').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    signupSource: text('signup_source', { enum: CHANNELS }).notNull(),
    /** Current alert status. The consent table holds the history. */
    alertsOn: flag('alerts_on'),
    /** They unsubscribed or stopped all emails. Only a confirmation from their inbox clears this. */
    emailsStopped: flag('emails_stopped'),
    /** When we last asked them to confirm, and whether that covers alerts as well as booking emails. */
    confirmAskedAt: time('confirm_asked_at'),
    confirmAlerts: flag('confirm_alerts'),
    pausedUntil: time('paused_until'),
    /** Mirrors the Klaviyo "Alert fatigue" segment. */
    isFatigued: flag('is_fatigued'),
    /** Mirrors the Klaviyo "Engaged neighbors" segment. */
    isEngaged: flag('is_engaged'),
    klaviyoProfileId: text('klaviyo_profile_id'),
    isSimulated: flag('is_simulated'),
    createdAt: createdAt(),
  },
  (t) => [index('homeowner_area').on(t.areaId)],
)

export const homeownerService = sqliteTable(
  'homeowner_service',
  {
    homeownerId: text('homeowner_id')
      .notNull()
      .references(() => homeowner.id, { onDelete: 'cascade' }),
    service: text('service').notNull(),
  },
  (t) => [primaryKey({ columns: [t.homeownerId, t.service] })],
)

/** Append-only record of every choice about alerts. */
export const consent = sqliteTable('consent', {
  id: id(),
  homeownerId: text('homeowner_id')
    .notNull()
    .references(() => homeowner.id, { onDelete: 'cascade' }),
  granted: integer('granted', { mode: 'boolean' }).notNull(),
  textVersion: text('text_version').notNull(),
  source: text('source').notNull(),
  createdAt: createdAt(),
})

/* ---------- Deals ---------- */

export const deal = sqliteTable(
  'deal',
  {
    id: id(),
    slug: text('slug').notNull().unique(),
    businessId: text('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    state: text('state', { enum: DEAL_STATES }).notNull().default('draft'),
    serviceDate: text('service_date').notNull(), // YYYY-MM-DD, local to the business
    windowStart: text('window_start').notNull(), // HH:MM
    windowEnd: text('window_end').notNull(),
    minHomes: integer('min_homes').notNull(),
    maxHomes: integer('max_homes').notNull(),
    cutoffAt: time('cutoff_at').notNull(),
    customerShare: real('customer_share').notNull(),
    roundTripMinutes: real('round_trip_minutes').notNull(),
    /** Highest number of homes ever joined. Keeps a reached price after a cancellation. */
    peakHomes: integer('peak_homes').notNull().default(0),
    publishedAt: time('published_at'),
    isSimulated: flag('is_simulated'),
    createdAt: createdAt(),
  },
  (t) => [
    index('deal_business').on(t.businessId, t.state),
    check('deal_home_range', sql`${t.minHomes} >= 1 and ${t.maxHomes} >= ${t.minHomes}`),
  ],
)

/** Written once at publish and never changed. */
export const dealPrice = sqliteTable(
  'deal_price',
  {
    dealId: text('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    homes: integer('homes').notNull(),
    priceCents: integer('price_cents').notNull(),
    savedMinutes: real('saved_minutes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.homes] })],
)

export const dealJoin = sqliteTable(
  'deal_join',
  {
    id: id(),
    dealId: text('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    /** Null for a customer the business booked itself. They never agreed to hear from us, so nothing about them goes to Klaviyo. */
    homeownerId: text('homeowner_id').references(() => homeowner.id),
    /** Normalized address, so two people in one home cannot book twice. */
    homeKey: text('home_key').notNull(),
    /** Where the crew goes. Kept here so a join never edits someone's saved profile. */
    name: text('name').notNull(),
    address: text('address').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    wantsUpdates: flag('wants_updates'),
    channel: text('channel', { enum: JOIN_CHANNELS }).notNull(),
    cancelledAt: time('cancelled_at'),
    servedAt: time('served_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('one_active_join_per_home')
      .on(t.dealId, t.homeKey)
      .where(sql`${t.cancelledAt} is null`),
  ],
)

/** Work the business booked outside BlockSave. A block can be opened around it. */
export const job = sqliteTable(
  'job',
  {
    id: id(),
    businessId: text('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    customerName: text('customer_name').notNull(),
    address: text('address').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    serviceDate: text('service_date').notNull(), // YYYY-MM-DD, local to the business
    windowStart: text('window_start').notNull(), // HH:MM
    windowEnd: text('window_end').notNull(),
    /** The block opened around this job, if any. */
    dealId: text('deal_id').references(() => deal.id, { onDelete: 'set null' }),
    isSimulated: flag('is_simulated'),
    createdAt: createdAt(),
  },
  (t) => [index('job_business').on(t.businessId, t.serviceDate)],
)

/** One row per homeowner matched when a deal is published. */
export const dealAlert = sqliteTable(
  'deal_alert',
  {
    dealId: text('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    homeownerId: text('homeowner_id')
      .notNull()
      .references(() => homeowner.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.homeownerId] })],
)

/** One per neighborhood a deal is offered to, so these rows are also the list of those neighborhoods. */
export const flyerBatch = sqliteTable(
  'flyer_batch',
  {
    id: id(),
    code: text('code').notNull().unique(),
    dealId: text('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    handedOut: integer('handed_out').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('one_flyer_code_per_deal_area').on(t.dealId, t.areaId)],
)

/** Anonymous visits. A visitor becomes a homeowner only when they give us their details. */
export const visit = sqliteTable(
  'visit',
  {
    id: id(),
    dealId: text('deal_id')
      .notNull()
      .references(() => deal.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    channel: text('channel', { enum: CHANNELS }).notNull(),
    visitorId: text('visitor_id').notNull(),
    homeownerId: text('homeowner_id').references(() => homeowner.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('one_visit_per_visitor').on(t.dealId, t.channel, t.visitorId)],
)

/* ---------- Messaging ---------- */

/** Written in the same transaction as the change it describes. `id` is Klaviyo's unique_id. */
export const outbox = sqliteTable(
  'outbox',
  {
    id: text('id').primaryKey(),
    metric: text('metric').notNull(),
    homeownerId: text('homeowner_id')
      .notNull()
      .references(() => homeowner.id, { onDelete: 'cascade' }),
    dealId: text('deal_id').references(() => deal.id, { onDelete: 'cascade' }),
    properties: text('properties', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    occurredAt: time('occurred_at').notNull(),
    status: text('status', { enum: ['pending', 'sending', 'sent', 'blocked', 'failed'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: time('next_attempt_at').notNull(),
    lastError: text('last_error'),
    sentAt: time('sent_at'),
  },
  (t) => [index('outbox_due').on(t.status, t.nextAttemptAt)],
)

/** Engagement read back from Klaviyo, one row per Klaviyo event. */
export const engagement = sqliteTable(
  'engagement',
  {
    klaviyoEventId: text('klaviyo_event_id').primaryKey(),
    kind: text('kind', { enum: ['received', 'opened', 'clicked', 'viewed', 'joined', 'scanned'] }).notNull(),
    homeownerId: text('homeowner_id')
      .notNull()
      .references(() => homeowner.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    dealId: text('deal_id').references(() => deal.id, { onDelete: 'set null' }),
    channel: text('channel', { enum: CHANNELS }).notNull(),
    occurredAt: time('occurred_at').notNull(),
  },
  (t) => [index('engagement_area').on(t.areaId, t.kind)],
)

export const syncCursor = sqliteTable('sync_cursor', {
  metric: text('metric').primaryKey(),
  since: time('since').notNull(),
  syncedAt: time('synced_at').notNull(),
})

/** Where each area stood at the last sync, so the screen can say what changed and why. */
export const rankSnapshot = sqliteTable(
  'rank_snapshot',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    businessId: text('business_id')
      .notNull()
      .references(() => business.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => area.id),
    rank: integer('rank').notNull(),
    engaged: integer('engaged').notNull(),
    joined: integer('joined').notNull(),
    flyerScans: integer('flyer_scans').notNull(),
    takenAt: time('taken_at').notNull(),
  },
  (t) => [index('rank_snapshot_latest').on(t.businessId, t.takenAt)],
)
