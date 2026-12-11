import type { Bill } from './types'
import type { EstimateBasis } from './forecast'
import { formatShort } from './dates'

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function money(n: number): string {
  return currency.format(n)
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function monthName(month: number): string {
  return MONTHS[month - 1] ?? ''
}

const FREQ_LABEL: Record<Bill['frequency'], string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  semiannual: 'Every 6 months',
  yearly: 'Yearly',
  once: 'One-time',
}

export function describeSchedule(bill: Bill): string {
  if (bill.frequency === 'once') {
    if (!bill.dueDate) return 'One-time'
    return bill.windowEndDate && bill.windowEndDate !== bill.dueDate
      ? `One-time · ${formatShort(bill.dueDate)}–${formatShort(bill.windowEndDate)}`
      : `One-time · ${formatShort(bill.dueDate)}`
  }
  const when =
    bill.windowEndDay != null
      ? `pay ${ordinal(bill.dueDay)}–${ordinal(bill.windowEndDay)}`
      : `due the ${ordinal(bill.dueDay)}`
  const month = bill.frequency === 'monthly' ? '' : ` (${monthName(bill.anchorMonth)} cycle)`
  return `${FREQ_LABEL[bill.frequency]} · ${when}${month}`
}

export function signedMoney(n: number): string {
  return (n > 0 ? '+' : n < 0 ? '−' : '') + currency.format(Math.abs(n))
}

export function signedPct(p: number | null): string {
  if (p == null) return ''
  const v = Math.round(p * 100)
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + '%'
}

const monthYear = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** 'YYYY-MM' or 'YYYY-MM-DD' → "Oct 2026" */
export function formatMonth(date: string): string {
  return monthYear.format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`))
}

/** Plain-English source of an estimate, e.g. "same month last year (Nov 2025)". */
export function describeEstimate(basis: EstimateBasis): string {
  switch (basis.kind) {
    case 'fixed':
      return 'the fixed amount'
    case 'yearAgo':
      return `same month last year (${formatMonth(basis.month)})`
    case 'average':
      return basis.count === 1
        ? 'the only amount from the last 12 months'
        : `average of the last ${basis.count} bills`
    case 'bill':
      return 'the amount set on the bill'
  }
}
