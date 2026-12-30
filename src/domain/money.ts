export const WHOLE_DOLLARS = 'Use whole dollars in every price box, such as 149.'

/** Reads a price typed in whole dollars, such as 149, $149 or 1,200. Null for anything else, cents included. */
export function centsFrom(text: string): number | null {
  const plain = text
    .trim()
    .replace(/^\$/, '')
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/\.0{1,2}$/, '')
  return /^\d{1,5}$/.test(plain) ? Number(plain) * 100 : null
}
