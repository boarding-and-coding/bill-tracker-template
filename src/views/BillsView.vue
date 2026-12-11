<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { newBill, useBudgetStore } from '@/stores/budget'
import { billHistory } from '@/lib/history'
import { describeSchedule, money, signedPct } from '@/lib/format'
import { FREQUENCY_MONTHS, type BillInput } from '@/lib/types'
import BillForm from '@/components/BillForm.vue'

const budget = useBudgetStore()
const router = useRouter()
const adding = ref(false)
const saveError = ref<string | null>(null)

const monthlyTotal = computed(() =>
  budget.bills
    .filter((b) => b.active && b.frequency !== 'once')
    .reduce(
      (sum, b) => sum + b.amount / FREQUENCY_MONTHS[b.frequency as keyof typeof FREQUENCY_MONTHS],
      0,
    ),
)

const rows = computed(() =>
  budget.bills.map((bill) => ({
    bill,
    history: billHistory(bill, budget.payments, budget.today, budget.statements),
  })),
)

async function add(input: BillInput) {
  saveError.value = null
  try {
    const id = await budget.saveBill(input)
    adding.value = false
    router.push({ name: 'bill', params: { id } })
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e)
  }
}
</script>

<template>
  <div class="head">
    <div>
      <h1>Bills</h1>
      <p class="muted">
        {{ budget.bills.length }} bills · about {{ money(monthlyTotal) }}/month in recurring bills
      </p>
    </div>
    <button v-if="!adding" class="btn primary" @click="adding = true">+ Add bill</button>
  </div>

  <div v-if="saveError" class="error-banner">{{ saveError }}</div>

  <div v-if="adding" class="card form-card">
    <BillForm :initial="newBill()" is-new @save="add" @cancel="adding = false" />
  </div>

  <div class="card list">
    <p v-if="budget.bills.length === 0" class="muted none">No bills yet.</p>
    <RouterLink
      v-for="{ bill, history } in rows"
      :key="bill.id"
      :to="{ name: 'bill', params: { id: bill.id } }"
      class="bill"
      :class="{ inactive: !bill.active }"
    >
      <div>
        <div class="name">
          {{ bill.name }}
          <span v-if="!bill.active" class="badge">paused</span>
          <span v-if="bill.autopay" class="badge">autopay</span>
          <span v-if="bill.category" class="badge">{{ bill.category }}</span>
          <span v-if="history.fixedMismatch" class="badge warn">price changed</span>
        </div>
        <div class="muted small">{{ describeSchedule(bill) }}</div>
      </div>
      <div class="num amount">
        {{ money(history.latest?.amount ?? bill.amount) }}
        <div class="muted small">
          <template v-if="history.vsPrevious && history.vsPrevious.delta !== 0">
            <span :class="history.vsPrevious.delta > 0 ? 'up' : 'down'">
              {{ history.vsPrevious.delta > 0 ? '▲' : '▼' }}
              {{ signedPct(history.vsPrevious.pct) }}
            </span>
          </template>
          <template v-else-if="history.latest">{{
            history.latest.paidOn ? 'last paid' : 'billed'
          }}</template>
          <template v-else-if="bill.amountType === 'estimated'">estimate</template>
          <template v-else>expected</template>
        </div>
      </div>
    </RouterLink>
  </div>
</template>

<style scoped>
.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
  gap: 12px;
}
.head p {
  margin: 4px 0 0;
}
.form-card {
  margin-bottom: 16px;
}
.list {
  overflow: hidden;
}
.bill {
  color: inherit;
  text-decoration: none;
  box-sizing: border-box;
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-top: 1px solid var(--border);
  cursor: pointer;
}
.bill:first-of-type {
  border-top: none;
}
.bill:hover,
.bill:focus-visible {
  background: var(--surface-2);
}
.bill.inactive {
  opacity: 0.55;
}
.up {
  color: var(--bad);
}
.down {
  color: var(--good);
}
.name {
  font-weight: 500;
  display: flex;
  gap: 6px;
  align-items: center;
  flex-wrap: wrap;
}
.small {
  font-size: 13px;
}
.amount {
  font-weight: 600;
  text-align: right;
}
.none {
  padding: 16px;
  margin: 0;
}
</style>
