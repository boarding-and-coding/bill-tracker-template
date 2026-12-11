import { describe, expect, it } from 'vitest'
import { billHistory, occurrenceDateForMonth } from '../history'
import type { Bill, Payment } from '../types'

const energy: Bill = {
  id: 'e',
  name: 'Energy',
  amount: 120,
  amountType: 'estimated',
  frequency: 'monthly',
  dueDay: 31,
  windowEndDay: null,
  anchorMonth: 1,
  paycheckRule: 'latest',
  dueDate: null,
  windowEndDate: null,
  startDate: '2025-01-01',
  endDate: null,
  category: '',
  autopay: false,
  notes: '',
  active: true,
}

const pay = (occurrenceDate: string, amount: number, billId = 'e'): Payment => ({
  id: `${billId}_${occurrenceDate}`,
  billId,
  occurrenceDate,
  paidOn: occurrenceDate,
  amount,
})

describe('billHistory', () => {
  const payments = [
    pay('2025-10-31', 100),
    pay('2026-09-30', 110),
    pay('2026-10-31', 132),
    pay('2026-10-31', 999, 'other-bill'),
  ]
  const h = billHistory(energy, payments, '2026-11-12')

  it('sorts entries and ignores other bills', () => {
    expect(h.entries.map((p) => p.amount)).toEqual([100, 110, 132])
  })

  it('compares the latest entry with the previous one and a year ago', () => {
    expect(h.vsPrevious).toEqual({ from: 110, to: 132, delta: 22, pct: 0.2 })
    expect(h.vsYearAgo).toMatchObject({ from: 100, to: 132, delta: 32 })
  })

  it('averages the 12 months ending with the latest entry', () => {
    // Nov 2025–Oct 2026 window: 110 and 132 (Oct 2025 is outside).
    expect(h.average12).toBe(121)
  })

  it('builds a continuous monthly series ending this month', () => {
    expect(h.monthly[0]).toEqual({ month: '2025-10', amount: 100 })
    expect(h.monthly[h.monthly.length - 1]).toEqual({ month: '2026-11', amount: null })
    expect(h.monthly).toHaveLength(14)
    expect(h.monthly.find((m) => m.month === '2026-10')!.amount).toBe(132)
  })

  it('shows at least 12 months and at most 24', () => {
    expect(billHistory(energy, [], '2026-11-12').monthly).toHaveLength(12)
    expect(billHistory(energy, [pay('2020-01-31', 5)], '2026-11-12').monthly).toHaveLength(24)
  })

  it('flags a fixed bill whose latest payment differs from its amount', () => {
    const fixed = { ...energy, amountType: 'fixed' as const, amount: 120 }
    expect(billHistory(fixed, payments, '2026-11-12').fixedMismatch).toMatchObject({
      from: 120,
      to: 132,
    })
    expect(billHistory(fixed, [pay('2026-10-31', 120)], '2026-11-12').fixedMismatch).toBeNull()
    expect(h.fixedMismatch).toBeNull() // estimated bills are expected to vary
  })

  it('is empty without payments', () => {
    const empty = billHistory(energy, [], '2026-11-12')
    expect([empty.latest, empty.vsPrevious, empty.average12, empty.min]).toEqual([
      null,
      null,
      null,
      null,
    ])
  })
})

describe('occurrenceDateForMonth', () => {
  it('uses the due day, clamped to the month', () => {
    expect(occurrenceDateForMonth(energy, '2027-02')).toBe('2027-02-28')
  })

  it('uses the due date for one-time bills', () => {
    expect(
      occurrenceDateForMonth({ ...energy, frequency: 'once', dueDate: '2026-12-05' }, '2026-01'),
    ).toBe('2026-12-05')
  })
})

describe('billHistory with billed amounts', () => {
  const statement = {
    id: 'e_2026-11-30',
    billId: 'e',
    occurrenceDate: '2026-11-30',
    amount: 169.73,
  }

  it('includes unpaid billed amounts, marked as not paid', () => {
    const h = billHistory(energy, [pay('2026-10-31', 132)], '2026-11-12', [statement])
    expect(h.latest).toMatchObject({ amount: 169.73, paidOn: null })
    expect(h.monthly[h.monthly.length - 1]).toEqual({ month: '2026-11', amount: 169.73 })
  })

  it('prefers the payment when both exist', () => {
    const h = billHistory(energy, [pay('2026-11-30', 170)], '2026-11-12', [statement])
    expect(h.entries).toHaveLength(1)
    expect(h.latest).toMatchObject({ amount: 170, paidOn: '2026-11-30' })
  })

  it('extends the chart to an upcoming month that is already billed', () => {
    const dec = { ...statement, id: 'e_2026-12-31', occurrenceDate: '2026-12-31' }
    const h = billHistory(energy, [], '2026-11-12', [dec])
    expect(h.monthly[h.monthly.length - 1]).toEqual({ month: '2026-12', amount: 169.73 })
  })
})
