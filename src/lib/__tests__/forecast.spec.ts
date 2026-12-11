import { describe, expect, it } from 'vitest'
import {
  buildForecast,
  estimateAmount,
  generatePayPeriods,
  indexPayments,
  occurrencesForBill,
} from '../forecast'
import type { Bill, Settings } from '../types'

// 2026-11-06 is a Friday.
const settings: Settings = {
  payAnchorDate: '2026-11-06',
  payIntervalDays: 14,
  horizonPeriods: 4,
}

function bill(overrides: Partial<Bill>): Bill {
  return {
    id: 'b1',
    name: 'Bill',
    amount: 100,
    amountType: 'fixed',
    frequency: 'monthly',
    dueDay: 1,
    windowEndDay: null,
    anchorMonth: 1,
    paycheckRule: 'balance',
    dueDate: null,
    windowEndDate: null,
    startDate: '2026-01-01',
    endDate: null,
    category: '',
    autopay: false,
    notes: '',
    active: true,
    ...overrides,
  }
}

const noPayments = indexPayments([])

describe('generatePayPeriods', () => {
  it('starts at the payday on or before `from`, even if the anchor is in the future', () => {
    const periods = generatePayPeriods('2027-02-26', 14, '2026-11-10', 3)
    expect(periods.map((p) => p.payday)).toEqual(['2026-11-06', '2026-11-20', '2026-12-04'])
    expect(periods[0]!.end).toBe('2026-11-20')
  })

  it('treats a payday as the start of its own period', () => {
    expect(generatePayPeriods('2026-11-06', 14, '2026-11-20', 1)[0]!.payday).toBe('2026-11-20')
  })

  it('flags the third paycheck in a month', () => {
    // Jan 2027 paydays: 1st, 15th, 29th.
    const periods = generatePayPeriods('2026-11-06', 14, '2027-01-01', 4)
    expect(periods.map((p) => [p.payday, p.extraPaycheck])).toEqual([
      ['2027-01-01', false],
      ['2027-01-15', false],
      ['2027-01-29', true],
      ['2027-02-12', false],
    ])
  })
})

describe('occurrencesForBill', () => {
  it('clamps due days to short months', () => {
    const occ = occurrencesForBill(bill({ dueDay: 31 }), '2027-02-01', '2027-03-01', noPayments)
    expect(occ.map((o) => o.dueStart)).toEqual(['2027-02-28'])
  })

  it('handles windows that cross into the next month', () => {
    const occ = occurrencesForBill(
      bill({ dueDay: 25, windowEndDay: 5 }),
      '2026-12-01',
      '2026-12-10',
      noPayments,
    )
    expect(occ.map((o) => [o.dueStart, o.dueEnd])).toEqual([['2026-11-25', '2026-12-05']])
  })

  it('only generates quarterly bills in months aligned with the anchor month', () => {
    const occ = occurrencesForBill(
      bill({ frequency: 'quarterly', anchorMonth: 2, dueDay: 10 }),
      '2026-01-01',
      '2027-01-01',
      noPayments,
    )
    expect(occ.map((o) => o.dueStart)).toEqual([
      '2026-02-10',
      '2026-05-10',
      '2026-08-10',
      '2026-11-10',
    ])
  })

  it('respects start and end dates', () => {
    const occ = occurrencesForBill(
      bill({ dueDay: 15, startDate: '2026-11-20', endDate: '2027-01-31' }),
      '2026-10-01',
      '2027-04-01',
      noPayments,
    )
    expect(occ.map((o) => o.dueStart)).toEqual(['2026-12-15', '2027-01-15'])
  })

  it('skips inactive bills', () => {
    expect(
      occurrencesForBill(bill({ active: false }), '2026-01-01', '2027-01-01', noPayments),
    ).toEqual([])
  })
})

describe('estimateAmount', () => {
  const known = [
    { occurrenceDate: '2025-11-24', amount: 150 },
    { occurrenceDate: '2026-07-24', amount: 400 },
    { occurrenceDate: '2026-08-24', amount: 330 },
    { occurrenceDate: '2026-09-24', amount: 290 },
    { occurrenceDate: '2026-10-24', amount: 200 },
  ]
  const variable = bill({ amountType: 'estimated', amount: 120 })

  it('uses the same month last year for variable bills', () => {
    expect(estimateAmount(variable, known, '2026-11-24')).toEqual({
      amount: 150,
      basis: { kind: 'yearAgo', month: '2025-11' },
    })
  })

  it('falls back to the average of the previous 12 months, not just the latest few', () => {
    // Dec 2026: no Dec 2025; Dec 2025–Nov 2026 has 400, 330, 290, 200.
    expect(estimateAmount(variable, known, '2026-12-24')).toEqual({
      amount: 305,
      basis: { kind: 'average', count: 4 },
    })
  })

  it('uses the bill amount with nothing recorded', () => {
    expect(estimateAmount(variable, [], '2026-11-24')).toEqual({
      amount: 120,
      basis: { kind: 'bill' },
    })
  })

  it('uses the fixed amount for fixed bills', () => {
    expect(estimateAmount(bill({ amount: 42 }), known, '2026-11-24').amount).toBe(42)
  })
})

describe('buildForecast', () => {
  const today = '2026-11-10'
  // Periods: Nov 6–19, Nov 20–Dec 3, Dec 4–17, Dec 18–31.

  it('puts single-date bills in the period containing the due date', () => {
    const f = buildForecast({
      settings,
      bills: [bill({ id: 'phone', dueDay: 22, amount: 80 })],
      payments: [],
      today,
    })
    expect(f.periods.map((p) => p.items.map((i) => i.dueStart))).toEqual([
      [],
      ['2026-11-22'],
      [],
      ['2026-12-22'],
    ])
    expect(f.periods[1]!.total).toBe(80)
  })

  it('balances flexible bills toward the lighter paycheck', () => {
    const f = buildForecast({
      settings,
      bills: [
        bill({ id: 'mortgage', name: 'Mortgage', dueDay: 1, windowEndDay: 15, amount: 1500 }),
        // Heavy fixed bill on Dec 5 → the Dec 4 paycheck is loaded.
        bill({ id: 'car', name: 'Car', dueDay: 5, amount: 600 }),
      ],
      payments: [],
      today,
    })
    // Dec 1–15 window: candidates are the Nov 20 and Dec 4 paychecks.
    const mortgage = f.periods.map((p) => p.items.some((i) => i.key === 'mortgage_2026-12-01'))
    expect(mortgage).toEqual([false, true, false, false])
  })

  it('places paid occurrences in the period they were paid', () => {
    const f = buildForecast({
      settings,
      bills: [bill({ id: 'mortgage', dueDay: 1, windowEndDay: 15, amount: 1500 })],
      payments: [
        {
          id: 'mortgage_2026-12-01',
          billId: 'mortgage',
          occurrenceDate: '2026-12-01',
          paidOn: '2026-12-10',
          amount: 1500,
        },
      ],
      today,
    })
    const item = f.periods[2]!.items[0]!
    expect(item.status).toBe('paid')
    expect(f.periods[2]!.remaining).toBe(0)
    expect(f.periods[2]!.paidTotal).toBe(1500)
  })

  it('reports unpaid bills from before the current period as past due, and marks overdue ones', () => {
    const f = buildForecast({
      settings,
      bills: [
        bill({ id: 'water', dueDay: 1, startDate: '2026-10-15' }),
        bill({ id: 'gym', dueDay: 8, startDate: '2026-11-01' }),
      ],
      payments: [],
      today,
    })
    expect(f.pastDue.map((i) => i.key)).toEqual(['water_2026-11-01'])
    expect(f.periods[0]!.items.map((i) => [i.key, i.status])).toEqual([
      ['gym_2026-11-08', 'overdue'],
    ])
  })

  it('returns nothing until a payday is configured', () => {
    expect(
      buildForecast({
        settings: { ...settings, payAnchorDate: '' },
        bills: [bill({})],
        payments: [],
        today,
      }),
    ).toEqual({ periods: [], pastDue: [] })
  })
})

describe('paycheck rules and moves', () => {
  // Paid every other Friday starting Oct 30; today is Thu Nov 12.
  // Periods: Oct 30–Nov 12, Nov 13–26, Nov 27–Dec 10, Dec 11–24.
  const mine: Settings = { payAnchorDate: '2026-11-13', payIntervalDays: 14, horizonPeriods: 4 }
  const today = '2026-11-12'
  const mortgage = (paycheckRule: Bill['paycheckRule']) =>
    bill({ id: 'm', name: 'Mortgage', dueDay: 1, windowEndDay: 15, amount: 1500, paycheckRule })

  const where = (f: ReturnType<typeof buildForecast>, key: string) =>
    f.periods.findIndex((p) => p.items.some((i) => i.key === key))

  it("'latest' uses the last paycheck before the deadline", () => {
    const f = buildForecast({ settings: mine, bills: [mortgage('latest')], payments: [], today })
    expect(where(f, 'm_2026-11-01')).toBe(1) // Nov 13 paycheck
    expect(where(f, 'm_2026-12-01')).toBe(3) // Dec 11 paycheck
  })

  it("'earliest' uses the first paycheck that overlaps the window", () => {
    const f = buildForecast({ settings: mine, bills: [mortgage('earliest')], payments: [], today })
    expect(where(f, 'm_2026-11-01')).toBe(0) // Oct 30 paycheck
    expect(where(f, 'm_2026-12-01')).toBe(2) // Nov 27 paycheck
  })

  it("'latest' leaves a bill out when its last paycheck is beyond the forecast", () => {
    const f = buildForecast({
      settings: { ...mine, horizonPeriods: 2 },
      bills: [bill({ id: 'x', dueDay: 20, windowEndDay: 5, paycheckRule: 'latest' })],
      payments: [],
      today,
    })
    // Nov 20–Dec 5 window: the Nov 27 paycheck (outside a 2-period forecast) is the latest.
    expect(where(f, 'x_2026-11-20')).toBe(-1)
  })

  it('a move overrides the rule and is flagged', () => {
    const f = buildForecast({
      settings: mine,
      bills: [mortgage('earliest')],
      payments: [],
      overrides: [
        { id: 'm_2026-11-01', billId: 'm', occurrenceDate: '2026-11-01', payday: '2026-11-13' },
      ],
      today,
    })
    expect(where(f, 'm_2026-11-01')).toBe(1)
    expect(f.periods[1]!.items[0]!.moved).toBe(true)
    expect(f.periods[1]!.items[0]!.movableTo).toEqual(['2026-10-30', '2026-11-13'])
  })

  it('ignores a move to a paycheck after the deadline', () => {
    const f = buildForecast({
      settings: mine,
      bills: [mortgage('earliest')],
      payments: [],
      overrides: [
        { id: 'm_2026-11-01', billId: 'm', occurrenceDate: '2026-11-01', payday: '2026-11-27' },
      ],
      today,
    })
    expect(where(f, 'm_2026-11-01')).toBe(0)
  })

  it('can move a single-date bill to an earlier paycheck', () => {
    const f = buildForecast({
      settings: mine,
      bills: [bill({ id: 'phone', dueDay: 30 })],
      payments: [],
      overrides: [
        {
          id: 'phone_2026-11-30',
          billId: 'phone',
          occurrenceDate: '2026-11-30',
          payday: '2026-11-13',
        },
      ],
      today,
    })
    expect(where(f, 'phone_2026-11-30')).toBe(1)
  })

  it('a move wins over the payment date', () => {
    const f = buildForecast({
      settings: mine,
      bills: [mortgage('earliest')],
      payments: [
        {
          id: 'm_2026-11-01',
          billId: 'm',
          occurrenceDate: '2026-11-01',
          paidOn: '2026-11-10',
          amount: 1500,
        },
      ],
      overrides: [
        { id: 'm_2026-11-01', billId: 'm', occurrenceDate: '2026-11-01', payday: '2026-11-13' },
      ],
      today,
    })
    expect(where(f, 'm_2026-11-01')).toBe(1)
  })
})

describe('billed amounts (statements)', () => {
  const mine: Settings = { payAnchorDate: '2026-11-13', payIntervalDays: 14, horizonPeriods: 2 }
  const today = '2026-11-13'
  const energy = bill({ id: 'e', name: 'Energy', dueDay: 24, amountType: 'estimated' })
  const paid = (date: string, amount: number) => ({
    id: `e_${date}`,
    billId: 'e',
    occurrenceDate: date,
    paidOn: date,
    amount,
  })
  const history = [paid('2026-08-24', 400), paid('2026-09-24', 330), paid('2026-10-24', 290)]
  const nov = (f: ReturnType<typeof buildForecast>) =>
    f.periods.flatMap((p) => p.items).find((i) => i.key === 'e_2026-11-24')!

  it('uses the billed amount instead of the estimate', () => {
    const f = buildForecast({
      settings: mine,
      bills: [energy],
      payments: history,
      statements: [
        { id: 'e_2026-11-24', billId: 'e', occurrenceDate: '2026-11-24', amount: 169.73 },
      ],
      today,
    })
    const item = nov(f)
    expect(item).toMatchObject({ amount: 169.73, amountSource: 'billed', estimated: false })
    expect(item.estimate.amount).toBe(340) // still reported, for the "set amount" hint
    expect(f.periods[0]!.total).toBe(169.73)
  })

  it('a payment beats the billed amount', () => {
    const f = buildForecast({
      settings: mine,
      bills: [energy],
      payments: [...history, paid('2026-11-24', 171)],
      statements: [
        { id: 'e_2026-11-24', billId: 'e', occurrenceDate: '2026-11-24', amount: 169.73 },
      ],
      today,
    })
    expect(nov(f)).toMatchObject({ amount: 171, amountSource: 'paid' })
  })

  it('billed amounts feed later estimates', () => {
    const f = buildForecast({
      settings: { ...mine, horizonPeriods: 4 },
      bills: [energy],
      payments: history,
      statements: [{ id: 'e_2026-11-24', billId: 'e', occurrenceDate: '2026-11-24', amount: 100 }],
      today,
    })
    const dec = f.periods.flatMap((p) => p.items).find((i) => i.key === 'e_2026-12-24')!
    expect(dec).toMatchObject({ amount: 280, estimated: true }) // (400+330+290+100)/4
  })
})
