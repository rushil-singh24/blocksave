export type DealState = 'draft' | 'open' | 'confirmed' | 'completed' | 'not_filled' | 'cancelled'

const NEXT: Record<DealState, readonly DealState[]> = {
  draft: ['open', 'cancelled'],
  open: ['confirmed', 'not_filled', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  not_filled: [],
  cancelled: [],
}

export const canMove = (from: DealState, to: DealState) => NEXT[from].includes(to)

export function assertMove(from: DealState, to: DealState): void {
  if (!canMove(from, to)) throw new Error(`A deal cannot move from ${from} to ${to}`)
}

export const stateAtCutoff = (homesJoined: number, minHomes: number) => (homesJoined >= minHomes ? 'confirmed' : 'not_filled')
