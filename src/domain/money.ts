/** Reads a price typed in dollars, such as 149, $149.50 or 1,200. Null when it is not one. */
export function centsFrom(text: string): number | null {
  const plain = text.trim().replace(/^\$/, '').replace(/,(?=\d{3}(\D|$))/g, '')
  return /^\d{1,5}(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null
}
