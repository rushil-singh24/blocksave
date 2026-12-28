/** Home services a crew can offer and a homeowner can ask for. The keys are stored, so never rename one. */
export const SERVICES = {
  'gutter-cleaning': 'Gutter cleaning',
  'window-washing': 'Window washing',
  'pressure-washing': 'Pressure washing',
  'lawn-care': 'Lawn care',
  'leaf-removal': 'Leaf removal',
  'tree-trimming': 'Tree trimming',
  'snow-removal': 'Snow removal',
  'chimney-sweeping': 'Chimney sweeping',
} as const

export type Service = keyof typeof SERVICES

export const serviceName = (service: string) => SERVICES[service as Service] ?? service
