import type { ISODate } from './dates'

export type Frequency = 'monthly' | 'quarterly' | 'semiannual' | 'yearly' | 'once'

export const FREQUENCY_MONTHS: Record<Exclude<Frequency, 'once'>, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
}

/** Stored at users/{uid}/bills/{id}. */
export interface Bill {
  id: string
  name: string
  /** Fixed amount, or the starting estimate for variable bills. */
  amount: number
  /** 'estimated' bills plan with the same month last year, else the 12-month average,
   *  once amounts are recorded; a Statement for an occurrence beats both. */
  amountType: 'fixed' | 'estimated'
  frequency: Frequency

  // Recurring bills (frequency !== 'once')
  /** Day of month the bill is due (or the first day it can be paid, for a window). */
  dueDay: number
  /** Last day of a flexible payment window, e.g. 15 for "pay between the 1st and 15th".
   *  If smaller than dueDay, the window runs into the next month. null = single due date. */
  windowEndDay: number | null
  /** For quarterly/semiannual/yearly: a month (1-12) in which the bill is due. */
  anchorMonth: number
  /** For bills with a payment window that spans more than one paycheck: which one pays it.
   *  'latest' (default) = last paycheck on or before the deadline; 'balance' = whichever
   *  paycheck has the least committed. Individual occurrences can
   *  still be moved with an Override. */
  paycheckRule: PaycheckRule

  // One-time bills (frequency === 'once')
  dueDate: ISODate | null
  windowEndDate: ISODate | null

  /** No occurrences are generated that end before this date. */
  startDate: ISODate
  /** Optional: no occurrences start after this date (e.g. last loan payment). */
  endDate: ISODate | null

  category: string
  autopay: boolean
  notes: string
  active: boolean
}

export type PaycheckRule = 'balance' | 'earliest' | 'latest'

export type BillInput = Omit<Bill, 'id'>

/** Stored at users/{uid}/payments/{billId}_{dueStart}. One per paid occurrence. */
export interface Payment {
  id: string
  billId: string
  /** dueStart of the occurrence that was paid. */
  occurrenceDate: ISODate
  paidOn: ISODate
  amount: number
}

/** Stored at users/{uid}/statements/{billId}_{dueStart}. The billed amount for one
 *  occurrence, known before it is paid (e.g. the statement arrived). A payment, once made,
 *  takes precedence. Planned: statement uploads will attach usage details (kWh etc.) here. */
export interface Statement {
  id: string
  billId: string
  /** dueStart of the occurrence the statement is for. */
  occurrenceDate: ISODate
  amount: number
}

/** Stored at users/{uid}/overrides/{billId}_{dueStart}. The user moved one occurrence
 *  to a specific paycheck. */
export interface Override {
  id: string
  billId: string
  occurrenceDate: ISODate
  /** Payday of the pay period the occurrence was moved to. */
  payday: ISODate
}

/** Stored at users/{uid}/settings/profile. */
export interface Settings {
  /** Any known payday; all others are found by stepping payIntervalDays from it. */
  payAnchorDate: ISODate
  payIntervalDays: number
  /** How many pay periods ahead the dashboard shows. */
  horizonPeriods: number
}

export const DEFAULT_SETTINGS: Settings = {
  payAnchorDate: '',
  payIntervalDays: 14,
  horizonPeriods: 6,
}

export function paymentId(billId: string, occurrenceDate: ISODate): string {
  return `${billId}_${occurrenceDate}`
}
