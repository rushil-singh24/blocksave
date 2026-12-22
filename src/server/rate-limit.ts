const hits = new Map<string, number[]>()

/** Per process, which fits this app: one server and one SQLite file. */
export function isRateLimited(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => t > now - windowMs)
  if (hits.size > 5_000) hits.clear()
  if (recent.length >= limit) {
    hits.set(key, recent)
    return true
  }
  hits.set(key, [...recent, now])
  return false
}
