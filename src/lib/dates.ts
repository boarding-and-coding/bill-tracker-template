/**
 * Date helpers that work on plain 'YYYY-MM-DD' strings.
 *
 * All math is done in UTC so that daylight-saving changes and the browser's
 * time zone can never shift a due date by a day. Only `todayISO()` looks at
 * the local clock, because "today" is what the user sees on their calendar.
 */

export type ISODate = string

const DAY_MS = 86_400_000

export function parseISO(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}

export function toISO(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10)
}

export function makeISO(year: number, month: number, day: number): ISODate {
  return toISO(Date.UTC(year, month - 1, day))
}

export function todayISO(now: Date = new Date()): ISODate {
  return makeISO(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function addDays(date: ISODate, days: number): ISODate {
  return toISO(parseISO(date) + days * DAY_MS)
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(b) - parseISO(a)) / DAY_MS)
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Day-of-month clamped to the month's length (e.g. the 31st in February → the 28th/29th). */
export function clampedDate(year: number, month: number, day: number): ISODate {
  return makeISO(year, month, Math.min(day, daysInMonth(year, month)))
}

export function yearMonth(date: ISODate): { year: number; month: number } {
  const [y, m] = date.split('-').map(Number)
  return { year: y!, month: m! }
}

/** Shift a (year, month) pair by n months. */
export function addMonths(year: number, month: number, n: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + n
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a < b ? a : b
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a > b ? a : b
}

const shortFormat = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const longFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

export function formatShort(date: ISODate): string {
  return shortFormat.format(parseISO(date))
}

export function formatLong(date: ISODate): string {
  return longFormat.format(parseISO(date))
}
