export interface Pixel {
  x: number
  y: number
}

/** Moves crowded pins just far enough apart to read. Returns how far each one should shift. */
export function spreadPins(points: Pixel[], gap: number, rounds = 60): Pixel[] {
  const at = points.map((p) => ({ ...p }))
  for (let round = 0; round < rounds; round++) {
    let moved = false
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const a = at[i]!,
          b = at[j]!
        let dx = b.x - a.x,
          dy = b.y - a.y
        let distance = Math.hypot(dx, dy)
        if (distance >= gap - 0.01) continue
        if (distance < 0.01) {
          dx = 1
          dy = 0
          distance = 1
        }
        const push = (gap - Math.min(distance, gap)) / 2 || gap / 2
        a.x -= (dx / distance) * push
        a.y -= (dy / distance) * push
        b.x += (dx / distance) * push
        b.y += (dy / distance) * push
        moved = true
      }
    }
    if (!moved) break
  }
  return at.map((p, i) => ({ x: p.x - points[i]!.x, y: p.y - points[i]!.y }))
}
