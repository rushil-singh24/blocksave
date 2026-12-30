import { estimateDriveMinutes, type Point } from './geo'

export interface Stop extends Point {
  id: string
}

type Cost = (a: Point, b: Point) => number

/** Minutes for base, every stop in order, then back to base. */
export function routeMinutes(base: Point, stops: Point[], cost: Cost = estimateDriveMinutes): number {
  const path = [base, ...stops, base]
  return path.slice(1).reduce((total, p, i) => total + cost(path[i]!, p), 0)
}

function nearestNeighbor<T extends Point>(base: Point, stops: T[], cost: Cost): T[] {
  const left = [...stops]
  const order: T[] = []
  let here: Point = base
  while (left.length) {
    let best = 0
    for (let i = 1; i < left.length; i++) if (cost(here, left[i]!) < cost(here, left[best]!)) best = i
    const [next] = left.splice(best, 1)
    order.push(next!)
    here = next!
  }
  return order
}

/** Nearest neighbor, then 2-opt: keep reversing sections while that shortens the loop. */
export function planRoute<T extends Point>(base: Point, stops: T[], cost: Cost = estimateDriveMinutes): T[] {
  let order = nearestNeighbor(base, stops, cost)
  let best = routeMinutes(base, order, cost)
  for (let improved = true; improved;) {
    improved = false
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]
        const minutes = routeMinutes(base, candidate, cost)
        if (minutes < best - 1e-9) {
          order = candidate
          best = minutes
          improved = true
        }
      }
    }
  }
  return order
}

/** Minutes after midnight that the crew reaches each stop. The window starts at the first home. */
export function arrivalTimes(
  stops: Point[],
  startMinute: number,
  minutesPerJob: number,
  minutesPerStop: number,
  setupMinutesSaved = 0,
  cost: Cost = estimateDriveMinutes,
): number[] {
  let clock = startMinute
  return stops.map((stop, i) => {
    if (i > 0)
      clock +=
        (i === 1 ? minutesPerJob : Math.max(0, minutesPerJob - setupMinutesSaved)) +
        minutesPerStop +
        cost(stops[i - 1]!, stop)
    return Math.round(clock)
  })
}
