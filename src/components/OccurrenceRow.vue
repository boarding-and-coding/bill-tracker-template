<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PeriodItem } from '@/lib/forecast'
import { formatLong, formatShort } from '@/lib/dates'
import { describeEstimate, money } from '@/lib/format'
import { useBudgetStore } from '@/stores/budget'

const props = defineProps<{
  item: PeriodItem
  /** Payday of the period this row is shown in (absent for past-due rows). */
  periodPayday?: string
}>()
const budget = useBudgetStore()

const mode = ref<'pay' | 'move' | 'amount' | null>(null)
const amount = ref(0)
const paidOn = ref('')
const busy = ref(false)

const dueLabel = computed(() =>
  props.item.flexible
    ? `${formatShort(props.item.dueStart)}–${formatShort(props.item.dueEnd)}`
    : formatShort(props.item.dueStart),
)

const canMove = computed(
  () => props.periodPayday != null && (props.item.movableTo.length > 1 || props.item.moved),
)

function startPay() {
  amount.value = props.item.amount
  paidOn.value = budget.today
  mode.value = 'pay'
}

function startAmount() {
  amount.value = props.item.amount
  mode.value = 'amount'
}

const estimateNote = computed(() =>
  props.item.estimate.basis.kind === 'fixed'
    ? null
    : `Estimate: ${money(props.item.estimate.amount)}, from ${describeEstimate(props.item.estimate.basis)}.`,
)

async function run(fn: () => Promise<void>) {
  busy.value = true
  try {
    await fn()
    mode.value = null
  } finally {
    busy.value = false
  }
}

const confirmPay = () => run(() => budget.markPaid(props.item, Number(amount.value), paidOn.value))
const saveAmount = () =>
  run(() => budget.setStatement(props.item.bill.id, props.item.dueStart, Number(amount.value)))
const clearAmount = () =>
  run(() => budget.setStatement(props.item.bill.id, props.item.dueStart, null))
const undo = () => run(() => budget.markUnpaid(props.item))
const moveTo = (payday: string) =>
  run(() => budget.moveOccurrence(props.item, payday === 'auto' ? null : payday))
</script>

<template>
  <li class="row" :class="item.status">
    <div class="main">
      <div class="name">
        {{ item.bill.name }}
        <span v-if="item.bill.autopay" class="badge">autopay</span>
      </div>
      <div class="meta muted">
        <span v-if="item.flexible">Pay {{ dueLabel }}</span>
        <span v-else>Due {{ dueLabel }}</span>
        <span v-if="item.status === 'paid'"> · paid {{ formatShort(item.payment!.paidOn) }}</span>
        <span v-if="item.moved"> · moved here</span>
      </div>
    </div>

    <span v-if="item.status === 'overdue'" class="badge bad">overdue</span>

    <div class="amount num">
      {{ money(item.amount) }}
      <span v-if="item.estimated" class="est muted" :title="estimateNote ?? undefined">est.</span>
      <span v-else-if="item.amountSource === 'billed'" class="est muted" title="Amount you entered"
        >billed</span
      >
    </div>

    <div class="actions">
      <button v-if="item.status === 'paid'" class="btn small" :disabled="busy" @click="undo">
        Undo
      </button>
      <template v-else-if="!mode">
        <button class="btn small" @click="startAmount">
          {{ item.statement ? 'Edit amount' : 'Set amount' }}
        </button>
        <button v-if="canMove" class="btn small" @click="mode = 'move'">Move</button>
        <button class="btn small" @click="startPay">Mark paid</button>
      </template>
    </div>

    <div v-if="mode === 'move'" class="pay-form">
      <label class="field move">
        Pay from the paycheck on
        <select
          :value="periodPayday"
          :disabled="busy"
          @change="moveTo(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="d in item.movableTo" :key="d" :value="d">
            {{ formatLong(d) }}
          </option>
          <option v-if="item.moved" value="auto">Automatic (undo move)</option>
        </select>
      </label>
      <button type="button" class="btn small" @click="mode = null">Done</button>
    </div>

    <form v-if="mode === 'amount'" class="pay-form" @submit.prevent="saveAmount">
      <p v-if="estimateNote" class="note muted">{{ estimateNote }}</p>
      <label class="field">
        Amount billed
        <input v-model.number="amount" type="number" step="0.01" min="0" required />
      </label>
      <button class="btn primary small" :disabled="busy">Save</button>
      <button type="button" class="btn small" @click="mode = null">Cancel</button>
      <button
        v-if="item.statement"
        type="button"
        class="btn small"
        :disabled="busy"
        @click="clearAmount"
      >
        {{ item.bill.amountType === 'fixed' ? 'Use fixed amount' : 'Use estimate' }}
      </button>
    </form>

    <form v-if="mode === 'pay'" class="pay-form" @submit.prevent="confirmPay">
      <label class="field">
        Amount
        <input v-model.number="amount" type="number" step="0.01" min="0" required />
      </label>
      <label class="field">
        Paid on
        <input v-model="paidOn" type="date" required />
      </label>
      <button class="btn primary small" :disabled="busy">Save</button>
      <button type="button" class="btn small" @click="mode = null">Cancel</button>
    </form>
  </li>
</template>

<style scoped>
.row {
  display: grid;
  grid-template-columns: 1fr auto auto auto;
  align-items: center;
  gap: 4px 12px;
  padding: 10px 16px;
  border-top: 1px solid var(--border);
}
.row.paid .name,
.row.paid .amount {
  color: var(--muted);
  text-decoration: line-through;
  text-decoration-color: var(--border);
}
.name {
  font-weight: 500;
  display: flex;
  gap: 6px;
  align-items: center;
}
.meta {
  font-size: 13px;
}
.amount {
  font-weight: 600;
  text-align: right;
}
.est {
  font-size: 11px;
  font-weight: 400;
}
.actions {
  min-width: 80px;
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}
.pay-form .field.move {
  width: 220px;
}
.pay-form {
  grid-column: 1 / -1;
  display: flex;
  gap: 8px;
  align-items: flex-end;
  flex-wrap: wrap;
  padding: 8px 0 4px;
}
.pay-form .field {
  width: 150px;
}
.note {
  flex-basis: 100%;
  margin: 0;
  font-size: 13px;
}
@media (max-width: 560px) {
  .row {
    grid-template-columns: 1fr auto;
  }
  .row > .badge {
    display: none;
  }
  .actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }
}
</style>
