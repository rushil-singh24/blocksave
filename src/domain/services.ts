/** Home services a crew can offer and a homeowner can ask for. The keys are stored, so never rename one. */
export const SERVICES = {
  'gutter-cleaning': 'Gutter cleaning',
  'window-washing': 'Window washing',
  'pressure-washing': 'Pressure washing',
  'house-cleaning': 'House cleaning',
  'carpet-cleaning': 'Carpet cleaning',
  'lawn-care': 'Lawn mowing and care',
  'leaf-removal': 'Leaf removal',
  'tree-trimming': 'Tree trimming',
  'landscaping': 'Landscaping',
  'snow-removal': 'Snow removal',
  'hvac-service': 'HVAC tune-up',
  'chimney-sweeping': 'Chimney sweeping',
  'dryer-vent-cleaning': 'Dryer vent cleaning',
  'plumbing': 'Plumbing checkup',
  'electrical': 'Electrical work',
  'house-painting': 'House painting',
  'roof-inspection': 'Roof inspection',
  'fence-repair': 'Fence and deck repair',
  'driveway-sealing': 'Driveway sealing',
  'pest-control': 'Pest control',
  'pool-service': 'Pool service',
  'junk-removal': 'Junk removal',
  'other': 'Other',
} as const

export type Service = keyof typeof SERVICES
export const SERVICE_KEYS = Object.keys(SERVICES) as Service[]

/** What a homeowner sees when choosing `other`. It covers every service an owner typed in. */
export const OTHER_FOR_HOMEOWNERS = 'Any other home service'

/** `custom` is what the owner typed for `other`. */
export const serviceName = (service: string, custom?: string | null) => (service === 'other' && custom ? custom : (SERVICES[service as Service] ?? service))
