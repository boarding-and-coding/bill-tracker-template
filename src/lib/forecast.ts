/**
 * Pay-period forecasting.
 *
 * A pay period runs from one payday up to (not including) the next. A bill
 * occurrence belongs to the period whose paycheck has to cover it:
 *
 *  - Single due date: the period that contains the due date.
 *  - Flexible window (e.g. mortgage payable the 1st–15th): any period whose
 *    payday falls on or before the end of the window and that overlaps the
 *    window. The bill's `paycheckRule` picks one: the earliest, the latest,
 *    or (default) whichever has the least committed so far. Balanced bills
 *    are placed after everything else.
 *  - Moved by the user (an Override): the chosen period, as long as that
 *    payday is on or before the end of the window. Overrides win over
 *    everything, including payment dates.
 *  - Paid: the period containing the date it was paid, kept within the
 *    candidates so a payment logged late doesn't fall outside the window.
 *
 * Amounts: the payment if paid, else the billed Statement if entered, else the
 * fixed amount, else an estimate (see `estimateAmount`).
 *
 * Everything here is pure: same input, same output, no Firestore and no clock.
 */
import { addDays, addMonths, clampedDate, diffDays, yearMonth, type ISODate } from './dates'
import {
  FREQUENCY_MONTHS,
  paymentId,
  type Bill,
  type Override,
  type Payment,
  type Settings,
  type Statement,
} from './types'
import { knownAmounts, monthKey, shiftMonth, type HistoryEntry, type MonthKey } from './history'

/** How far back to look for unpaid bills that are past due. */
export const PAST_DUE_LOOKBACK_DAYS = 90

export interface PayPeriod {
  payday: ISODate
  /** Exclusive: the next payday. */
  end: ISODate
  /** True when this payday is one more than the usual number in its month
   *  (with biweekly pay, the third paycheck that happens twice a year). */
  extraPaycheck: boolean
}

export interface Occurrence {
  /** Same as the payment id for this occurrence: `${billId}_${dueStart}`. */
  key: string
  bill: Bill
  dueStart: ISODate
  dueEnd: ISODate
  flexible: boolean
  amount: number
  /** Where `amount` came from. */
  amountSource: 'paid' | 'billed' | 'fixed' | 'estimate'
  /** True when the amount is a guess (estimated bill with no payment or statement). */
  estimated: boolean
  /** How the estimate was made; shown so the number is never a mystery. */
  estimate: Estimate
  payment: Payment | null
  statement: Statement | null
}

export type EstimateBasis =
  | { kind: 'fixed' }
  /** The amount recorded for the same month a year earlier. */
  | { kind: 'yearAgo'; month: MonthKey }
  /** Average of the amounts recorded in the 12 months before this occurrence. */
  | { kind: 'average'; count: number }
  /** Nothing recorded recently: the amount set on the bill. */
  | { kind: 'bill' }

export interface Estimate {
  amount: number
  basis: EstimateBasis
}

export type OccurrenceStatus = 'paid' | 'overdue' | 'upcoming'

export interface PeriodItem extends Occurrence {
  status: OccurrenceStatus
  /** True when the user moved this occurrence to its period. */
  moved: boolean
  /** Paydays in the forecast this occurrence could be moved to (payday on or before dueEnd). */
  movableTo: ISODate[]
}

export interface PeriodSummary {
  period: PayPeriod
  items: PeriodItem[]
  /** All bills assigned to this period, paid or not. */
  total: number
  paidTotal: number
  remaining: number
}

export interface Forecast {
  periods: PeriodSummary[]
  /** Unpaid occurrences whose window closed before the current pay period. */
  pastDue: PeriodItem[]
}

export function generatePayPeriods(
  anchor: ISODate,
  intervalDays: number,
  from: ISODate,
  count: number,
): PayPeriod[] {
  const steps = Math.floor(diffDays(anchor, from) / intervalDays)
  const usualPerMonth = Math.floor(365.25 / 12 / intervalDays)
  const periods: PayPeriod[] = []
  let payday = addDays(anchor, steps * intervalDays)
  for (let i = 0; i < count; i++) {
    const end = addDays(payday, intervalDays)
    const earlier = addDays(payday, -usualPerMonth * intervalDays)
    periods.push({
      payday,
      end,
      extraPaycheck: usualPerMonth > 0 && earlier.slice(0, 7) === payday.slice(0, 7),
    })
    payday = end
  }
  return periods
}

export type PaymentIndex = {
  payments: Payment[]
  statements: Statement[]
  byId: Map<string, Payment>
  statementById: Map<string, Statement>
}

export function indexPayments(payments: Payment[], statements: Statement[] = []): PaymentIndex {
  return {
    payments,
    statements,
    byId: new Map(payments.map((p) => [p.id, p])),
    statementById: new Map(statements.map((s) => [s.id, s])),
  }
}

/**
 * The amount to plan for when nothing is billed or paid yet.
 *
 * Fixed bills use their amount. Variable bills (e.g. energy) are seasonal, so
 * the best guess is the same month last year; without that, the average of
 * the 12 months before the occurrence (what the bill page's 12-month average
 * shows); without any recorded amounts, the amount set on the bill.
 */
export function estimateAmount(
  bill: Bill,
  known: Pick<HistoryEntry, 'occurrenceDate' | 'amount'>[],
  occurrenceDate: ISODate,
): Estimate {
  if (bill.amountType === 'fixed') return { amount: bill.amount, basis: { kind: 'fixed' } }

  const month = monthKey(occurrenceDate)
  const yearAgo = shiftMonth(month, -12)
  const sameMonth = known.filter((k) => monthKey(k.occurrenceDate) === yearAgo)
  if (sameMonth.length) {
    return {
      amount: round2(sameMonth.reduce((s, k) => s + k.amount, 0)),
      basis: { kind: 'yearAgo', month: yearAgo },
    }
  }

  const recent = known.filter((k) => {
    const m = monthKey(k.occurrenceDate)
    return m >= shiftMonth(month, -12) && m < month
  })
  if (recent.length) {
    return {
      amount: round2(recent.reduce((s, k) => s + k.amount, 0) / recent.length),
      basis: { kind: 'average', count: recent.length },
    }
  }
  return { amount: bill.amount, basis: { kind: 'bill' } }
}

/** Due windows of a bill that overlap [rangeStart, rangeEnd). */
function dueWindows(bill: Bill, rangeStart: ISODate, rangeEnd: ISODate): [ISODate, ISODate][] {
  if (bill.frequency === 'once') {
    if (!bill.dueDate) return []
    return [[bill.dueDate, bill.windowEndDate ?? bill.dueDate]]
  }

  const interval = FREQUENCY_MONTHS[bill.frequency]
  const windows: [ISODate, ISODate][] = []
  // Start a month early so a window that began last month and runs into this one is caught.
  let { year, month } = addMonths(yearMonth(rangeStart).year, yearMonth(rangeStart).month, -1)
  const last = yearMonth(rangeEnd)
  while (year * 12 + month <= last.year * 12 + last.month) {
    const offset = (((month - bill.anchorMonth) % interval) + interval) % interval
    if (interval === 1 || offset === 0) {
      const start = clampedDate(year, month, bill.dueDay)
      let end = start
      if (bill.windowEndDay != null) {
        const endMonth =
          bill.windowEndDay >= bill.dueDay ? { year, month } : addMonths(year, month, 1)
        end = clampedDate(endMonth.year, endMonth.month, bill.windowEndDay)
      }
      windows.push([start, end])
    }
    ;({ year, month } = addMonths(year, month, 1))
  }
  return windows
}

/** Occurrences of a bill whose due window overlaps [rangeStart, rangeEnd). */
export function occurrencesForBill(
  bill: Bill,
  rangeStart: ISODate,
  rangeEnd: ISODate,
  index: PaymentIndex,
): Occurrence[] {
  if (!bill.active) return []
  const known = knownAmounts(bill.id, index.payments, index.statements)

  return dueWindows(bill, rangeStart, rangeEnd)
    .filter(
      ([start, end]) =>
        end >= rangeStart &&
        start < rangeEnd &&
        end >= bill.startDate &&
        (bill.endDate == null || start <= bill.endDate),
    )
    .map(([dueStart, dueEnd]) => {
      const key = paymentId(bill.id, dueStart)
      const payment = index.byId.get(key) ?? null
      const statement = index.statementById.get(key) ?? null
      const estimate = estimateAmount(bill, known, dueStart)
      const amountSource: Occurrence['amountSource'] = payment
        ? 'paid'
        : statement
          ? 'billed'
          : bill.amountType === 'fixed'
            ? 'fixed'
            : 'estimate'
      return {
        key,
        bill,
        dueStart,
        dueEnd,
        flexible: dueStart !== dueEnd,
        amount: payment?.amount ?? statement?.amount ?? estimate.amount,
        amountSource,
        estimated: amountSource === 'estimate',
        estimate,
        payment,
        statement,
      }
    })
}

function statusOf(occ: Occurrence, today: ISODate): OccurrenceStatus {
  if (occ.payment) return 'paid'
  return occ.dueEnd < today ? 'overdue' : 'upcoming'
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export interface ForecastInput {
  settings: Settings
  bills: Bill[]
  payments: Payment[]
  /** Billed amounts entered before paying. */
  statements?: Statement[]
  overrides?: Override[]
  today: ISODate
}

export function buildForecast({
  settings,
  bills,
  payments,
  statements = [],
  overrides = [],
  today,
}: ForecastInput): Forecast {
  if (!settings.payAnchorDate || settings.payIntervalDays <= 0 || settings.horizonPeriods <= 0) {
    return { periods: [], pastDue: [] }
  }

  const periods = generatePayPeriods(
    settings.payAnchorDate,
    settings.payIntervalDays,
    today,
    settings.horizonPeriods,
  )
  const horizonStart = periods[0]!.payday
  const horizonEnd = periods[periods.length - 1]!.end
  const index = indexPayments(payments, statements)
  const overrideFor = new Map(overrides.map((o) => [o.id, o]))

  const occurrences = bills.flatMap((bill) =>
    occurrencesForBill(bill, addDays(horizonStart, -PAST_DUE_LOOKBACK_DAYS), horizonEnd, index),
  )

  const pastDue: PeriodItem[] = []
  const buckets: PeriodItem[][] = periods.map(() => [])
  const committed: number[] = periods.map(() => 0)
  const balanceQueue: { item: PeriodItem; candidates: number[] }[] = []

  const place = (item: PeriodItem, periodIndex: number) => {
    buckets[periodIndex]!.push(item)
    committed[periodIndex]! += item.amount
  }

  for (const occ of occurrences) {
    const movableTo = periods.filter((p) => p.payday <= occ.dueEnd).map((p) => p.payday)
    const item: PeriodItem = { ...occ, status: statusOf(occ, today), moved: false, movableTo }

    if (occ.dueEnd < horizonStart) {
      if (!occ.payment) pastDue.push(item)
      continue
    }

    // A user move wins, as long as that paycheck arrives before the deadline.
    const override = overrideFor.get(occ.key)
    if (override && override.payday <= occ.dueEnd) {
      item.moved = true
      if (override.payday < horizonStart) {
        place(item, 0) // planned from a past paycheck but still in play: show it now
        continue
      }
      const target = periods.findIndex((p) => p.payday === override.payday)
      if (target !== -1) place(item, target)
      // Not found: moved to a payday beyond the forecast, so it isn't shown.
      continue
    }

    const candidates = periods
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.payday <= occ.dueEnd && p.end > occ.dueStart)
      .map(({ i }) => i)
    if (candidates.length === 0) continue
    const first = candidates[0]!
    const last = candidates[candidates.length - 1]!

    if (occ.payment) {
      const paidIn = periods.findIndex(
        (p) => occ.payment!.paidOn >= p.payday && occ.payment!.paidOn < p.end,
      )
      place(item, paidIn === -1 ? first : Math.min(Math.max(paidIn, first), last))
    } else if (occ.bill.paycheckRule === 'latest') {
      // If another payday after the forecast still lands in the window, that's the real
      // "latest" paycheck, so the bill belongs to a period beyond the forecast.
      if (periods[last]!.end > occ.dueEnd) place(item, last)
    } else if (candidates.length === 1 || occ.bill.paycheckRule === 'earliest') {
      place(item, first)
    } else {
      balanceQueue.push({ item, candidates })
    }
  }

  balanceQueue
    .sort((a, b) => a.item.dueEnd.localeCompare(b.item.dueEnd) || b.item.amount - a.item.amount)
    .forEach(({ item, candidates }) => {
      // Least-committed candidate wins; ties go to the earliest period.
      const best = candidates.reduce((min, i) => (committed[i]! < committed[min]! ? i : min))
      place(item, best)
    })

  const summaries = periods.map((period, i): PeriodSummary => {
    const items = buckets[i]!.sort(
      (a, b) => a.dueStart.localeCompare(b.dueStart) || a.bill.name.localeCompare(b.bill.name),
    )
    const total = round2(items.reduce((s, it) => s + it.amount, 0))
    const paidTotal = round2(items.filter((it) => it.payment).reduce((s, it) => s + it.amount, 0))
    return { period, items, total, paidTotal, remaining: round2(total - paidTotal) }
  })

  pastDue.sort((a, b) => a.dueEnd.localeCompare(b.dueEnd))
  return { periods: summaries, pastDue }
}
