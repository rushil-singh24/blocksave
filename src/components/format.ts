const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const exact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export const money = (cents: number) => (cents % 100 === 0 ? whole : exact).format(cents / 100)
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const rangeLabel = ({ from, to }: { from: number; to: number }) => (from === to ? plural(from, 'home') : `${from} to ${to} homes`)
