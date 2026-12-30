import type { DealState } from '@/domain/deal-state'

const LABEL: Record<DealState, string> = {
  draft: 'Draft',
  open: 'Open to join',
  confirmed: 'Confirmed block',
  completed: 'Completed',
  not_filled: 'Not enough homes',
  cancelled: 'Cancelled',
}

export const DealStateLabel = ({ state }: { state: DealState }) => (
  <span
    className={`inline-block rounded-control px-2 py-0.5 text-sm font-semibold ${state === 'open' || state === 'confirmed' ? 'bg-sign text-paper' : 'border border-control text-asphalt'}`}
  >
    {LABEL[state]}
  </span>
)
