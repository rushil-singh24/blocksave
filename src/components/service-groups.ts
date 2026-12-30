import type { Service } from '@/domain/services'

/** The long list in three parts, so it can be scanned. `other` always comes last, on its own. */
export const SERVICE_GROUPS: { label: string; services: Service[] }[] = [
  {
    label: 'Outside',
    services: [
      'gutter-cleaning',
      'window-washing',
      'pressure-washing',
      'lawn-care',
      'leaf-removal',
      'tree-trimming',
      'landscaping',
      'snow-removal',
      'driveway-sealing',
      'fence-repair',
      'pool-service',
    ],
  },
  { label: 'Inside', services: ['house-cleaning', 'carpet-cleaning', 'house-painting', 'junk-removal'] },
  {
    label: 'Checkups and repairs',
    services: [
      'hvac-service',
      'chimney-sweeping',
      'dryer-vent-cleaning',
      'plumbing',
      'electrical',
      'roof-inspection',
      'pest-control',
    ],
  },
]
