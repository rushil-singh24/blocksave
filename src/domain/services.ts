/** Home services a crew can offer. The key is stored; the label is shown. */
export const SERVICES = {
  'gutter-cleaning': 'Gutter cleaning',
  'window-cleaning': 'Window cleaning',
  'pressure-washing': 'Pressure washing',
  'lawn-care': 'Lawn care',
  'leaf-removal': 'Leaf removal',
  'snow-removal': 'Snow removal',
  'pest-control': 'Pest control',
  'house-painting': 'House painting',
} as const

export type Service = keyof typeof SERVICES
