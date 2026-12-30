import { expect, it } from 'vitest'
import { spreadPins } from './spread-pins'

it('separates crowded pins and leaves the rest alone', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 5, y: 3 },
    { x: 0, y: 0 },
    { x: 400, y: 400 },
  ]
  const shifts = spreadPins(points, 34)
  const at = points.map((p, i) => ({ x: p.x + shifts[i]!.x, y: p.y + shifts[i]!.y }))
  for (let i = 0; i < 4; i++)
    for (let j = i + 1; j < 4; j++)
      expect(Math.hypot(at[i]!.x - at[j]!.x, at[i]!.y - at[j]!.y)).toBeGreaterThan(32)
  expect(shifts[3]).toEqual({ x: 0, y: 0 })
})
