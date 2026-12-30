import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client'
import { homeowner, visit, type dealJoin } from '../db/schema'
import { areasOf, type Deal } from './deals'

/** Where on a block each home counts. A block can cover several neighborhoods, and every home belongs to exactly one of them. */
export function homeAreas(db: Db, d: Pick<Deal, 'id' | 'areaId'>) {
  const offered = new Set([d.areaId, ...areasOf(db, d).map((a) => a.id)])
  /** Someone living just past the edge of the block counts under its main neighborhood. */
  const within = (areaId: string | undefined) => (areaId && offered.has(areaId) ? areaId : undefined)
  return {
    offered: [...offered],
    ofAlert: (homeAreaId: string) => within(homeAreaId) ?? d.areaId,
    ofJoin(j: Pick<typeof dealJoin.$inferSelect, 'homeownerId' | 'channel'>): string {
      if (!j.homeownerId) return d.areaId
      const home = within(
        db.select({ areaId: homeowner.areaId }).from(homeowner).where(eq(homeowner.id, j.homeownerId)).get()
          ?.areaId,
      )
      if (home || j.channel !== 'flyer') return home ?? d.areaId
      const scan = db
        .select({ areaId: visit.areaId })
        .from(visit)
        .where(and(eq(visit.dealId, d.id), eq(visit.channel, 'flyer'), eq(visit.homeownerId, j.homeownerId)))
        .get()
      return within(scan?.areaId) ?? d.areaId
    },
  }
}
