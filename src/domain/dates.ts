import { PLANNING, TIME_ZONE } from './config'

/** Dates are YYYY-MM-DD strings on the business's calendar. */
export function localDate(at: Date, timeZone = TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Monday and Sunday of the week that contains `date`. */
export function weekOf(date: string): { start: string; end: string } {
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
  const start = addDays(date, -weekday)
  return { start, end: addDays(start, 6) }
}

/** The instant a wall-clock time happens in the business's time zone. */
export function localTime(date: string, time: string, timeZone = TIME_ZONE): Date {
  const utc = new Date(`${date}T${time}:00Z`)
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(utc)
      .map((p) => [p.type, p.value]),
  )
  const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`)
  return new Date(utc.getTime() + (utc.getTime() - shown))
}

export const showDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`))

export function showTime(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

export const showShortDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(
    new Date(`${date}T00:00:00Z`),
  )

/** Mondays of the next `count` weeks that still leave time to send alerts and collect joins. */
export function planningWeeks(today: string, count: number, leadDays: number): string[] {
  const first = weekOf(today).start
  const start = workDay(first) >= addDays(today, leadDays) ? first : addDays(first, 7)
  const from = workDay(start) >= addDays(today, leadDays) ? start : addDays(start, 7)
  return Array.from({ length: count }, (_, i) => addDays(from, i * 7))
}

/** The first day a block can still be opened for. */
export const firstBlockDay = (today: string) => addDays(today, PLANNING.minLeadDays)

/** Two days before the work day, but never today, so there is always time to join. */
export function suggestedCutoff(serviceDate: string, today: string): string {
  const usual = addDays(serviceDate, -2),
    tomorrow = addDays(today, 1)
  return usual > tomorrow ? usual : tomorrow
}

/** Months are YYYY-MM strings. */
export const monthOf = (date: string) => date.slice(0, 7)
export const isMonth = (text: string | undefined): text is string =>
  /^20\d\d-(0[1-9]|1[0-2])$/.test(text ?? '')
export const isDay = (text: string | undefined): text is string =>
  /^20\d\d-\d\d-\d\d$/.test(text ?? '') &&
  isMonth(monthOf(text!)) &&
  addDays(`${monthOf(text!)}-01`, Number(text!.slice(8)) - 1) === text

export function addMonths(month: string, months: number): string {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + months)
  return monthOf(d.toISOString())
}

/** Every day of a month, after one null for each empty box before the 1st in a week that starts on Sunday. */
export function monthDays(month: string): (string | null)[] {
  const first = `${month}-01`
  const count = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8))
  return [
    ...Array<null>(new Date(`${first}T00:00:00Z`).getUTCDay()).fill(null),
    ...Array.from({ length: count }, (_, i) => addDays(first, i)),
  ]
}

export const showMonth = (month: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
    new Date(`${month}-01T00:00:00Z`),
  )

/** The day we suggest for a week: Thursday, late enough for a midweek cutoff. */
export const workDay = (monday: string) => addDays(monday, 3)
