import {
  AccountsApi,
  ApiKeySession,
  EventsApi,
  FlowsApi,
  ListsApi,
  MetricsApi,
  ProfilesApi,
  RetryWithExponentialBackoff,
  SegmentsApi,
  TemplatesApi,
} from 'klaviyo-api'
import { RetryLater } from '../messaging/types'

/** The SDK sends this revision itself. It is written here so a test fails if an SDK upgrade changes it. */
export const REVISION = '2026-10-15'
const TIMEOUT_MS = 15_000

/** The SDK sets no timeout, and one hung request would hold up every message behind it. */
class WithTimeout extends RetryWithExponentialBackoff {
  requestWithRetry(config: Parameters<RetryWithExponentialBackoff['requestWithRetry']>[0]) {
    return super.requestWithRetry({ ...config, timeout: TIMEOUT_MS })
  }
}

/** `attempts` is 1 while the app runs, because the outbox does its own retrying. */
export function klaviyoClient(apiKey: string, attempts = 1) {
  const session = new ApiKeySession(apiKey, new WithTimeout({ numRetries: attempts, maxInterval: 30 }))
  return {
    accounts: new AccountsApi(session),
    events: new EventsApi(session),
    flows: new FlowsApi(session),
    lists: new ListsApi(session),
    metrics: new MetricsApi(session),
    profiles: new ProfilesApi(session),
    segments: new SegmentsApi(session),
    templates: new TemplatesApi(session),
  }
}
export type KlaviyoClient = ReturnType<typeof klaviyoClient>

interface HttpError {
  response?: {
    status: number
    headers?: Record<string, unknown>
    data?: { errors?: { detail?: string; source?: { pointer?: string } }[] }
  }
}

/** Turns an SDK error into ours. The original holds the request headers, which include the key, so it is never passed on. */
export function readError(error: unknown): Error {
  if (error instanceof RetryLater) return error
  if (!(error as { isAxiosError?: boolean })?.isAxiosError)
    return error instanceof Error ? new Error(error.message) : new Error('Unknown error')
  const { response } = error as HttpError
  if (!response) return new RetryLater('Klaviyo could not be reached')
  const seconds = Number(response.headers?.['retry-after'])
  const first = response.data?.errors?.[0]
  const message = `Klaviyo answered ${response.status}${first?.detail ? `: ${first.detail}${first.source?.pointer ? ` (${first.source.pointer})` : ''}` : ''}`
  if (response.status === 429 || response.status === 408 || response.status >= 500)
    return new RetryLater(message, seconds > 0 ? seconds * 1000 : undefined)
  return new Error(message)
}

export async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request()
  } catch (error) {
    throw readError(error)
  }
}

interface Page<T> {
  body: { data: T[]; links?: { next?: string | null } }
}

/** Every item across all pages. */
export async function* pages<P extends Page<unknown>>(
  load: (cursor?: string) => Promise<P>,
): AsyncGenerator<P['body']> {
  let cursor: string | undefined
  do {
    const { body } = await call(() => load(cursor))
    yield body
    cursor = body.links?.next
      ? (new URL(body.links.next).searchParams.get('page[cursor]') ?? undefined)
      : undefined
  } while (cursor)
}
