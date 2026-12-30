import { z } from 'zod'

const LOCAL_SECRET = 'blocksave-local-development-only-secret'

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined)

/** Loopback and private network addresses, which are the only places the local secret is allowed. */
export function isLocalAddress(url: string): boolean {
  const { hostname } = new URL(url)
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    /^(127|10)\.\d+\.\d+\.\d+$/.test(hostname) ||
    /^192\.168\.\d+\.\d+$/.test(hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(hostname)
  )
}

export const envSchema = z
  .object({
    KLAVIYO_API_KEY: optionalText.refine(
      (v) => !v || v.startsWith('pk_'),
      'must be a private key that starts with pk_',
    ),
    EMAIL_ALLOWLIST: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.email('must be a comma-separated list of email addresses'))),
    APP_URL: optionalText
      .pipe(z.url().default('http://localhost:3000'))
      .transform((v) => v.replace(/\/$/, '')),
    DATABASE_PATH: optionalText.transform((v) => v ?? './data/blocksave.db'),
    AUTH_SECRET: optionalText.refine((v) => !v || v.length >= 32, 'must be at least 32 characters'),
    OPENROUTESERVICE_API_KEY: optionalText,
    PUBLIC_DEMO: optionalText.transform((v) => v === '1'),
  })
  .refine((e) => !e.PUBLIC_DEMO || !e.KLAVIYO_API_KEY, {
    path: ['KLAVIYO_API_KEY'],
    message: 'must be empty for the public demo, so that it can never send an email',
  })
  .refine((e) => e.AUTH_SECRET || isLocalAddress(e.APP_URL), {
    path: ['AUTH_SECRET'],
    message: 'is required when APP_URL is a public address',
  })
  .transform((e) => ({
    klaviyoApiKey: e.KLAVIYO_API_KEY,
    emailAllowlist: e.EMAIL_ALLOWLIST,
    appUrl: e.APP_URL,
    databasePath: e.DATABASE_PATH,
    authSecret: e.AUTH_SECRET ?? LOCAL_SECRET,
    openRouteServiceApiKey: e.OPENROUTESERVICE_API_KEY,
    /** Anyone may visit, and each visitor gets their own sample data. */
    publicDemo: e.PUBLIC_DEMO,
    /** Whether to offer one-click demo people, example details and the message log. */
    hasDemoTools: e.PUBLIC_DEMO || isLocalAddress(e.APP_URL),
    mode: e.KLAVIYO_API_KEY ? ('live' as const) : ('demo' as const),
  }))

export type Env = z.output<typeof envSchema>

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source)
  if (result.success) return result.data
  // Names and reasons only. Values could be secrets, so they are never included.
  const lines = result.error.issues.map((i) => `  ${String(i.path[0])} ${i.message}`)
  throw new Error(`Check .env.local:\n${lines.join('\n')}`)
}
