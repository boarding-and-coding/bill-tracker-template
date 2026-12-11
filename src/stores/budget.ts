/**
 * Live Firestore data for the signed-in user plus the computed forecast.
 *
 * Layout (all under users/{uid}, locked to the owner by firestore.rules):
 *   settings/profile          Settings
 *   bills/{billId}            Bill (without id)
 *   payments/{billId}_{date}  Payment (without id); date = occurrence dueStart
 *   overrides/{billId}_{date} Override (without id): occurrence moved to another paycheck
 *   statements/{billId}_{date} Statement (without id): billed amount, entered before paying
 */
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  addDoc,
  type Unsubscribe,
} from 'firebase/firestore'
import { db } from '@/firebase'
import { useAuthStore } from './auth'
import { todayISO, type ISODate } from '@/lib/dates'
import { buildForecast, type Occurrence } from '@/lib/forecast'
import {
  DEFAULT_SETTINGS,
  paymentId,
  type Bill,
  type BillInput,
  type Override,
  type Payment,
  type Settings,
  type Statement,
} from '@/lib/types'

export function newBill(): BillInput {
  return {
    name: '',
    amount: 0,
    amountType: 'fixed',
    frequency: 'monthly',
    dueDay: 1,
    windowEndDay: null,
    anchorMonth: new Date().getMonth() + 1,
    paycheckRule: 'latest',
    dueDate: null,
    windowEndDate: null,
    startDate: todayISO(),
    endDate: null,
    category: '',
    autopay: false,
    notes: '',
    active: true,
  }
}

export const useBudgetStore = defineStore('budget', () => {
  const auth = useAuthStore()

  const settings = ref<Settings>({ ...DEFAULT_SETTINGS })
  const bills = ref<Bill[]>([])
  const payments = ref<Payment[]>([])
  const overrides = ref<Override[]>([])
  const statements = ref<Statement[]>([])
  const loaded = ref(false)
  const error = ref<string | null>(null)
  const today = ref<ISODate>(todayISO())

  // Keep "today" current if the tab is left open overnight.
  setInterval(() => (today.value = todayISO()), 60_000)

  let unsubs: Unsubscribe[] = []

  function onError(e: Error) {
    error.value =
      e.message.includes('permission') || e.message.includes('PERMISSION')
        ? 'Permission denied. Is your Google account allowed in firestore.rules?'
        : e.message
  }

  watch(
    () => auth.user?.uid,
    (uid) => {
      unsubs.forEach((u) => u())
      unsubs = []
      settings.value = { ...DEFAULT_SETTINGS }
      bills.value = []
      payments.value = []
      overrides.value = []
      statements.value = []
      loaded.value = false
      error.value = null
      if (!uid) return

      let pending = 5
      const done = () => {
        if (--pending === 0) loaded.value = true
      }
      const base = `users/${uid}`

      unsubs.push(
        onSnapshot(
          doc(db, base, 'settings', 'profile'),
          (snap) => {
            settings.value = { ...DEFAULT_SETTINGS, ...(snap.data() as Partial<Settings>) }
            done()
          },
          onError,
        ),
        onSnapshot(
          collection(db, base, 'bills'),
          (snap) => {
            bills.value = snap.docs
              .map((d) => ({ ...newBill(), ...(d.data() as Partial<BillInput>), id: d.id }))
              .sort((a, b) => a.name.localeCompare(b.name))
            done()
          },
          onError,
        ),
        onSnapshot(
          collection(db, base, 'payments'),
          (snap) => {
            payments.value = snap.docs.map((d) => ({
              ...(d.data() as Omit<Payment, 'id'>),
              id: d.id,
            }))
            done()
          },
          onError,
        ),
        onSnapshot(
          collection(db, base, 'overrides'),
          (snap) => {
            overrides.value = snap.docs.map((d) => ({
              ...(d.data() as Omit<Override, 'id'>),
              id: d.id,
            }))
            done()
          },
          onError,
        ),
        onSnapshot(
          collection(db, base, 'statements'),
          (snap) => {
            statements.value = snap.docs.map((d) => ({
              ...(d.data() as Omit<Statement, 'id'>),
              id: d.id,
            }))
            done()
          },
          onError,
        ),
      )
    },
    { immediate: true },
  )

  const forecast = computed(() =>
    buildForecast({
      settings: settings.value,
      bills: bills.value,
      payments: payments.value,
      statements: statements.value,
      overrides: overrides.value,
      today: today.value,
    }),
  )

  const isConfigured = computed(() => !!settings.value.payAnchorDate)

  function userPath(): string {
    if (!auth.user) throw new Error('Not signed in')
    return `users/${auth.user.uid}`
  }

  async function saveSettings(next: Settings) {
    await setDoc(doc(db, userPath(), 'settings', 'profile'), next)
  }

  /** Returns the bill's id (new or existing). */
  async function saveBill(input: BillInput, id?: string): Promise<string> {
    if (id) {
      await setDoc(doc(db, userPath(), 'bills', id), input)
      return id
    }
    return (await addDoc(collection(db, userPath(), 'bills'), input)).id
  }

  async function deleteBill(id: string) {
    await deleteDoc(doc(db, userPath(), 'bills', id))
  }

  /** Create or replace the payment for one occurrence (also used to back-fill history). */
  async function recordPayment(
    billId: string,
    occurrenceDate: ISODate,
    amount: number,
    paidOn: ISODate,
  ) {
    const data: Omit<Payment, 'id'> = { billId, occurrenceDate, paidOn, amount }
    await setDoc(doc(db, userPath(), 'payments', paymentId(billId, occurrenceDate)), data)
  }

  async function deletePayment(billId: string, occurrenceDate: ISODate) {
    await deleteDoc(doc(db, userPath(), 'payments', paymentId(billId, occurrenceDate)))
  }

  /** Set the billed amount for one occurrence before it's paid, or pass null to clear it. */
  async function setStatement(billId: string, occurrenceDate: ISODate, amount: number | null) {
    const ref = doc(db, userPath(), 'statements', paymentId(billId, occurrenceDate))
    if (amount == null) {
      await deleteDoc(ref)
      return
    }
    const data: Omit<Statement, 'id'> = { billId, occurrenceDate, amount }
    await setDoc(ref, data)
  }

  const markPaid = (occ: Occurrence, amount: number, paidOn: ISODate = today.value) =>
    recordPayment(occ.bill.id, occ.dueStart, amount, paidOn)

  const markUnpaid = (occ: Occurrence) => deletePayment(occ.bill.id, occ.dueStart)

  /** Move one occurrence to the paycheck on `payday`, or pass null to go back to automatic. */
  async function moveOccurrence(occ: Occurrence, payday: ISODate | null) {
    const ref = doc(db, userPath(), 'overrides', paymentId(occ.bill.id, occ.dueStart))
    if (payday == null) {
      await deleteDoc(ref)
      return
    }
    const data: Omit<Override, 'id'> = { billId: occ.bill.id, occurrenceDate: occ.dueStart, payday }
    await setDoc(ref, data)
  }

  return {
    settings,
    bills,
    payments,
    overrides,
    statements,
    loaded,
    error,
    today,
    forecast,
    isConfigured,
    saveSettings,
    saveBill,
    deleteBill,
    markPaid,
    markUnpaid,
    recordPayment,
    deletePayment,
    setStatement,
    moveOccurrence,
  }
})
