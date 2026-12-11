/**
 * Per-bill price history, built from recorded payments and billed statements.
 *
 * Every entry is one data point: what that occurrence of the bill cost. A
 * payment is the final word; a statement (billed, not paid yet) fills in an
 * occurrence that has no payment. Pure functions only; `today` is passed in.
 */
import { addMonths, clampedDate, yearMonth, type ISODate } from './dates'
import type { Bill, Payment, Statement } from './types'

/** 'YYYY-MM' */
export type MonthKey = string

/** One known amount for one occurrence of a bill. */
export interface HistoryEntry {
  /** `${billId}_${occurrenceDate}`, same as the payment/statement id. */
  id: string
  billId: string
  occurrenceDate: ISODate
  amount: number
  /** null when billed but not paid yet (from a Statement). */
  paidOn: ISODate | null
}

export interface MonthPoint {
  month: MonthKey
  /** Sum of payments for occurrences in this month, or null when nothing was recorded. */
  amount: number | null
}

export interface Change {
  from: number
  to: number
  /** to − from */
  delta: number
  /** delta / from, or null when from is 0. */
  pct: number | null
}

export interface BillHistory {
  /** Known amounts for this bill, oldest first. */
  entries: HistoryEntry[]
  latest: HistoryEntry | null
  /** Latest vs the entry before it. */
  vsPrevious: Change | null
  /** Latest vs the entry 12 months earlier (same calendar month). */
  vsYearAgo: Change | null
  /** Average of entries in the 12 months ending with the latest entry. */
  average12: number | null
  min: number | null
  max: number | null
  /** Fixed bills only: the latest payment differs from the bill's configured amount. */
  fixedMismatch: Change | null
  /** Continuous months for charting, oldest first (12–24 months ending this month). */
  monthly: MonthPoint[]
}

export function monthKey(date: ISODate): MonthKey {
  return date.slice(0, 7)
}

export function shiftMonth(month: MonthKey, n: number): MonthKey {
  const [y, m] = month.split('-').map(Number)
  const r = addMonths(y!, m!, n)
  return `${r.year}-${String(r.month).padStart(2, '0')}`
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function change(from: number, to: number): Change {
  return { from, to, delta: round2(to - from), pct: from === 0 ? null : (to - from) / from }
}

/** The occurrence date a bill would have in a given month (used to back-fill history). */
export function occurrenceDateForMonth(bill: Bill, month: MonthKey): ISODate {
  if (bill.frequency === 'once' && bill.dueDate) return bill.dueDate
  const { year, month: m } = yearMonth(`${month}-01`)
  return clampedDate(year, m, bill.dueDay)
}

/**
 * Every known amount for one bill, oldest first: its payments, plus statements
 * for occurrences that haven't been paid.
 */
export function knownAmounts(
  billId: string,
  payments: Payment[],
  statements: Statement[] = [],
): HistoryEntry[] {
  const byId = new Map<string, HistoryEntry>()
  for (const s of statements) {
    if (s.billId === billId) byId.set(s.id, { ...s, paidOn: null })
  }
  for (const p of payments) {
    if (p.billId === billId) byId.set(p.id, { ...p })
  }
  return [...byId.values()].sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate))
}

export function billHistory(
  bill: Bill,
  payments: Payment[],
  today: ISODate,
  statements: Statement[] = [],
): BillHistory {
  const entries = knownAmounts(bill.id, payments, statements)

  const latest = entries[entries.length - 1] ?? null
  const previous = entries[entries.length - 2] ?? null

  let vsYearAgo: Change | null = null
  let average12: number | null = null
  if (latest) {
    const latestMonth = monthKey(latest.occurrenceDate)
    const yearAgoMonth = shiftMonth(latestMonth, -12)
    const yearAgo = entries.find((p) => monthKey(p.occurrenceDate) === yearAgoMonth)
    if (yearAgo) vsYearAgo = change(yearAgo.amount, latest.amount)

    const windowStart = shiftMonth(latestMonth, -11)
    const recent = entries.filter((p) => monthKey(p.occurrenceDate) >= windowStart)
    average12 = round2(recent.reduce((s, p) => s + p.amount, 0) / recent.length)
  }

  const amounts = entries.map((p) => p.amount)

  const byMonth = new Map<MonthKey, number>()
  for (const p of entries) {
    const k = monthKey(p.occurrenceDate)
    byMonth.set(k, round2((byMonth.get(k) ?? 0) + p.amount))
  }
  const lastEntry = latest ? monthKey(latest.occurrenceDate) : null
  // Extend past this month when an upcoming bill's amount is already known.
  const end = lastEntry && lastEntry > monthKey(today) ? lastEntry : monthKey(today)
  const first = entries[0] ? monthKey(entries[0].occurrenceDate) : end
  let start = shiftMonth(end, -11)
  if (first < start) start = first > shiftMonth(end, -23) ? first : shiftMonth(end, -23)
  const monthly: MonthPoint[] = []
  for (let m = start; m <= end; m = shiftMonth(m, 1)) {
    monthly.push({ month: m, amount: byMonth.get(m) ?? null })
  }

  return {
    entries,
    latest,
    vsPrevious: latest && previous ? change(previous.amount, latest.amount) : null,
    vsYearAgo,
    average12,
    min: amounts.length ? Math.min(...amounts) : null,
    max: amounts.length ? Math.max(...amounts) : null,
    fixedMismatch:
      bill.amountType === 'fixed' && latest && latest.amount !== bill.amount
        ? change(bill.amount, latest.amount)
        : null,
    monthly,
  }
}
