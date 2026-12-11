<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useBudgetStore } from '@/stores/budget'
import {
  billHistory,
  monthKey,
  occurrenceDateForMonth,
  type Change,
  type HistoryEntry,
} from '@/lib/history'
import { formatShort } from '@/lib/dates'
import { describeSchedule, formatMonth, money, signedMoney, signedPct } from '@/lib/format'
import type { BillInput } from '@/lib/types'
import BillForm from '@/components/BillForm.vue'
import AmountChart from '@/components/AmountChart.vue'

const props = defineProps<{ id: string }>()
const budget = useBudgetStore()
const router = useRouter()

const bill = computed(() => budget.bills.find((b) => b.id === props.id) ?? null)
const history = computed(() =>
  bill.value ? billHistory(bill.value, budget.payments, budget.today, budget.statements) : null,
)
/** Newest first, each with its change from the entry before it. */
const rows = computed(() => {
  const entries = history.value?.entries ?? []
  return entries
    .map((p, i) => ({ p, delta: i > 0 ? p.amount - entries[i - 1]!.amount : null }))
    .reverse()
})

const editingBill = ref(false)
const error = ref<string | null>(null)

async function guard(fn: () => Promise<unknown>) {
  error.value = null
  try {
    await fn()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function toInput(): BillInput {
  const rest: Partial<typeof bill.value> = { ...bill.value! }
  delete rest!.id
  return rest as BillInput
}

const saveBill = (input: BillInput) =>
  guard(async () => {
    await budget.saveBill(input, props.id)
    editingBill.value = false
  })

const removeBill = () =>
  guard(async () => {
    if (!confirm(`Delete "${bill.value!.name}"? Its payment history is kept.`)) return
    await budget.deleteBill(props.id)
    router.push({ name: 'bills' })
  })

const acceptNewAmount = (amount: number) =>
  guard(() => budget.saveBill({ ...toInput(), amount }, props.id))

// ---- history entries -----------------------------------------------------
const adding = ref(false)
const draft = reactive({ month: '', amount: 0, paidOn: '' })
const editingId = ref<string | null>(null)
const edit = reactive({ amount: 0, paidOn: '' })

function startAdd() {
  draft.month = monthKey(budget.today)
  draft.amount = history.value?.latest?.amount ?? bill.value!.amount
  draft.paidOn = ''
  adding.value = true
}

/**
 * Save one occurrence's amount. With a paid date it's a payment; without one it's billed
 * but not paid yet (a statement), and any payment for it is removed.
 */
async function saveAmount(occurrence: string, amount: number, paidOn: string) {
  if (paidOn) {
    await budget.recordPayment(props.id, occurrence, amount, paidOn)
  } else {
    await budget.setStatement(props.id, occurrence, amount)
    await budget.deletePayment(props.id, occurrence)
  }
}

const addEntry = () =>
  guard(async () => {
    const occurrence = occurrenceDateForMonth(bill.value!, draft.month)
    const existing = history.value?.entries.find((e) => e.occurrenceDate === occurrence)
    if (
      existing &&
      !confirm(`${formatMonth(draft.month)} already has ${money(existing.amount)}. Replace it?`)
    )
      return
    // Back-filling a past month without a paid date: assume it was paid when due.
    const paidOn = draft.paidOn || (occurrence < budget.today ? occurrence : '')
    await saveAmount(occurrence, Number(draft.amount), paidOn)
    adding.value = false
  })

function startEdit(e: HistoryEntry) {
  editingId.value = e.id
  edit.amount = e.amount
  edit.paidOn = e.paidOn ?? ''
}

const saveEdit = (e: HistoryEntry) =>
  guard(async () => {
    await saveAmount(e.occurrenceDate, Number(edit.amount), edit.paidOn)
    editingId.value = null
  })

const removeEntry = (e: HistoryEntry) =>
  guard(async () => {
    if (!confirm(`Remove the ${formatMonth(e.occurrenceDate)} entry (${money(e.amount)})?`)) return
    await budget.deletePayment(props.id, e.occurrenceDate)
    await budget.setStatement(props.id, e.occurrenceDate, null)
  })

/** Bills going up is bad news, so up = bad, down = good. */
function tone(c: Change | null): string {
  if (!c || c.delta === 0) return ''
  return c.delta > 0 ? 'up' : 'down'
}
function arrow(n: number | null): string {
  if (!n) return ''
  return n > 0 ? '▲' : '▼'
}
</script>

<template>
  <RouterLink to="/bills" class="back">← Bills</RouterLink>

  <div v-if="!budget.loaded" class="muted">Loading…</div>
  <div v-else-if="!bill" class="card empty">
    <h2>Bill not found</h2>
    <p class="muted">It may have been deleted.</p>
  </div>

  <template v-else-if="history">
    <div v-if="error" class="error-banner">{{ error }}</div>

    <header class="head">
      <div>
        <h1>{{ bill.name }}</h1>
        <div class="sub muted">
          {{ describeSchedule(bill) }}
          <span class="badge">{{ bill.amountType === 'fixed' ? 'fixed' : 'varies' }}</span>
          <span v-if="bill.autopay" class="badge">autopay</span>
          <span v-if="bill.category" class="badge">{{ bill.category }}</span>
          <span v-if="!bill.active" class="badge">paused</span>
        </div>
      </div>
      <button v-if="!editingBill" class="btn" @click="editingBill = true">Edit bill</button>
    </header>

    <div v-if="editingBill" class="card section">
      <BillForm
        :initial="toInput()"
        :is-new="false"
        @save="saveBill"
        @cancel="editingBill = false"
        @delete="removeBill"
      />
    </div>

    <div v-if="history.fixedMismatch" class="notice">
      <div>
        <strong>Price change.</strong>
        Your latest bill was {{ money(history.fixedMismatch.to) }},
        {{ signedMoney(history.fixedMismatch.delta) }}
        <template v-if="history.fixedMismatch.pct != null">
          ({{ signedPct(history.fixedMismatch.pct) }})
        </template>
        vs. the expected {{ money(history.fixedMismatch.from) }}.
      </div>
      <button class="btn small" @click="acceptNewAmount(history.fixedMismatch.to)">
        Make {{ money(history.fixedMismatch.to) }} the expected amount
      </button>
    </div>

    <section class="tiles">
      <div class="card tile">
        <div class="label">Last amount</div>
        <div class="value">{{ history.latest ? money(history.latest.amount) : '—' }}</div>
        <div v-if="history.latest" class="foot muted">
          {{ formatMonth(history.latest.occurrenceDate) }}
          <template v-if="!history.latest.paidOn"> · not paid yet</template>
        </div>
      </div>
      <div class="card tile">
        <div class="label">Vs. previous</div>
        <div class="value" :class="tone(history.vsPrevious)">
          <template v-if="history.vsPrevious">
            <span class="arrow" aria-hidden="true">{{ arrow(history.vsPrevious.delta) }}</span>
            {{
              history.vsPrevious.delta === 0 ? 'No change' : signedMoney(history.vsPrevious.delta)
            }}
          </template>
          <template v-else>—</template>
        </div>
        <div v-if="history.vsPrevious?.pct" class="foot muted">
          {{ signedPct(history.vsPrevious.pct) }}
        </div>
      </div>
      <div class="card tile">
        <div class="label">12-month average</div>
        <div class="value">{{ history.average12 != null ? money(history.average12) : '—' }}</div>
        <div v-if="history.min != null && history.min !== history.max" class="foot muted">
          {{ money(history.min) }} – {{ money(history.max!) }}
        </div>
      </div>
      <div class="card tile">
        <div class="label">Vs. a year ago</div>
        <div class="value" :class="tone(history.vsYearAgo)">
          <template v-if="history.vsYearAgo">
            <span class="arrow" aria-hidden="true">{{ arrow(history.vsYearAgo.delta) }}</span>
            {{ history.vsYearAgo.delta === 0 ? 'No change' : signedMoney(history.vsYearAgo.delta) }}
          </template>
          <template v-else>—</template>
        </div>
        <div v-if="history.vsYearAgo?.pct" class="foot muted">
          {{ signedPct(history.vsYearAgo.pct) }}
        </div>
      </div>
    </section>

    <section class="card section">
      <div class="section-head">
        <div>
          <h3>Amount per month</h3>
          <div class="muted small">
            {{ formatMonth(history.monthly[0]!.month) }} –
            {{ formatMonth(history.monthly[history.monthly.length - 1]!.month) }}
          </div>
        </div>
      </div>
      <div class="chart-wrap">
        <AmountChart
          :points="history.monthly"
          :reference="bill.amountType === 'fixed' ? bill.amount : null"
        />
      </div>
      <p v-if="!history.entries.length" class="muted small hint">
        Amounts appear here when you mark this bill paid or set its amount, or add past amounts
        below.
      </p>
    </section>

    <section class="card section">
      <div class="section-head">
        <h3>History</h3>
        <button v-if="!adding" class="btn small" @click="startAdd">+ Add amount</button>
      </div>

      <form v-if="adding" class="inline-form" @submit.prevent="addEntry">
        <label class="field">
          Month
          <input v-model="draft.month" type="month" required />
        </label>
        <label class="field">
          Amount
          <input v-model.number="draft.amount" type="number" step="0.01" min="0" required />
        </label>
        <label class="field">
          Paid on
          <input v-model="draft.paidOn" type="date" />
        </label>
        <button class="btn primary small">Save</button>
        <button type="button" class="btn small" @click="adding = false">Cancel</button>
        <p class="form-note muted">
          Leave “Paid on” blank for a bill you haven't paid yet. Past months left blank count as
          paid on the due date.
        </p>
      </form>

      <table v-if="rows.length" class="history">
        <thead>
          <tr>
            <th>Month</th>
            <th class="r">Amount</th>
            <th class="r">Change</th>
            <th class="hide-sm">Paid on</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ p, delta } in rows" :key="p.id">
            <template v-if="editingId === p.id">
              <td colspan="5">
                <div class="edit-month">{{ formatMonth(p.occurrenceDate) }}</div>
                <form class="row-form" @submit.prevent="saveEdit(p)">
                  <input v-model.number="edit.amount" type="number" step="0.01" min="0" required />
                  <input
                    v-model="edit.paidOn"
                    type="date"
                    aria-label="Paid on (blank if not paid yet)"
                    title="Paid on (blank if not paid yet)"
                  />
                  <button class="btn primary small">Save</button>
                  <button type="button" class="btn small" @click="editingId = null">Cancel</button>
                  <button type="button" class="btn small danger" @click="removeEntry(p)">
                    Remove
                  </button>
                </form>
              </td>
            </template>
            <template v-else>
              <td>{{ formatMonth(p.occurrenceDate) }}</td>
              <td class="r num strong">
                {{ money(p.amount) }}
                <span v-if="!p.paidOn" class="billed muted">billed</span>
              </td>
              <td class="r num" :class="delta ? (delta > 0 ? 'up' : 'down') : 'muted'">
                <template v-if="delta">
                  <span aria-hidden="true">{{ arrow(delta) }}</span> {{ signedMoney(delta) }}
                </template>
                <template v-else-if="delta === 0">—</template>
              </td>
              <td class="hide-sm muted">
                {{ p.paidOn ? formatShort(p.paidOn) : 'Not paid yet' }}
              </td>
              <td class="r actions">
                <button class="btn small" @click="startEdit(p)">Edit</button>
              </td>
            </template>
          </tr>
        </tbody>
      </table>
      <p v-else-if="!adding" class="muted small hint">No amounts recorded yet.</p>
    </section>
  </template>
</template>

<style scoped>
.back {
  display: inline-block;
  margin-bottom: 12px;
  color: var(--muted);
  text-decoration: none;
  font-size: 14px;
}
.back:hover {
  color: var(--text);
}
.empty {
  padding: 32px;
  text-align: center;
}
.head .btn {
  white-space: nowrap;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 16px;
}
.sub {
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
  margin-top: 4px;
  font-size: 14px;
}
.notice {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 16px;
  margin-bottom: 16px;
  border-radius: var(--radius);
  background: var(--warn-bg);
  color: var(--text);
  border: 1px solid var(--warn);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}
.tile {
  padding: 14px 16px;
}
.label {
  font-size: 13px;
  color: var(--muted);
}
.value {
  font-size: 22px;
  font-weight: 600;
  margin-top: 2px;
}
.value.up {
  color: var(--bad);
}
.value.down {
  color: var(--good);
}
.arrow {
  font-size: 13px;
  vertical-align: 2px;
}
.foot {
  font-size: 13px;
}
.section {
  margin-bottom: 16px;
  overflow: hidden;
}
.section-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
}
.chart-wrap {
  padding: 0 16px 12px;
}
.small {
  font-size: 13px;
}
.hint {
  padding: 0 16px 14px;
  margin: 0;
}
.inline-form {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-wrap: wrap;
  padding: 0 16px 14px;
}
.inline-form .field {
  width: 160px;
}
.form-note {
  flex-basis: 100%;
  margin: 0;
  font-size: 13px;
}
.billed {
  display: block;
  font-size: 11px;
  font-weight: 400;
}
table.history {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.history th {
  text-align: left;
  font-weight: 500;
  font-size: 12px;
  color: var(--muted);
  padding: 8px 16px;
  border-top: 1px solid var(--border);
}
.history td {
  padding: 8px 16px;
  border-top: 1px solid var(--border);
  vertical-align: middle;
}
.r {
  text-align: right;
}
.strong {
  font-weight: 600;
}
td.up {
  color: var(--bad);
}
td.down {
  color: var(--good);
}
.history td,
.history th {
  white-space: nowrap;
}
.history td:has(.row-form) {
  white-space: normal;
}
.edit-month {
  font-weight: 500;
  margin-bottom: 6px;
}
.row-form {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.row-form input {
  width: 140px;
}
@media (max-width: 640px) {
  .tiles {
    grid-template-columns: 1fr 1fr;
  }
  .hide-sm {
    display: none;
  }
  .history th,
  .history td {
    padding: 8px 10px;
  }
}
</style>
