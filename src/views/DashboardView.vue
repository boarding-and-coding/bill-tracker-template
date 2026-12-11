<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { useBudgetStore } from '@/stores/budget'
import { addDays, formatShort } from '@/lib/dates'
import { money } from '@/lib/format'
import OccurrenceRow from '@/components/OccurrenceRow.vue'

const budget = useBudgetStore()
const forecast = computed(() => budget.forecast)
const pastDueTotal = computed(() => forecast.value.pastDue.reduce((s, i) => s + i.amount, 0))

function range(payday: string, end: string): string {
  return `${formatShort(payday)} – ${formatShort(addDays(end, -1))}`
}
</script>

<template>
  <div v-if="!budget.loaded" class="muted">Loading…</div>

  <div v-else-if="!budget.isConfigured" class="card empty">
    <h2>Set up your pay schedule</h2>
    <p class="muted">Tell the app when you get paid, then add your bills.</p>
    <RouterLink to="/settings" class="btn primary">Go to settings</RouterLink>
  </div>

  <template v-else>
    <div v-if="budget.bills.length === 0" class="card empty">
      <h2>No bills yet</h2>
      <p class="muted">Add your recurring bills and they'll be sorted into pay periods.</p>
      <RouterLink to="/bills" class="btn primary">Add bills</RouterLink>
    </div>

    <section v-if="forecast.pastDue.length" class="card period pastdue">
      <header>
        <h3>Past due</h3>
        <span class="num total">{{ money(pastDueTotal) }}</span>
      </header>
      <ul>
        <OccurrenceRow v-for="item in forecast.pastDue" :key="item.key" :item="item" />
      </ul>
    </section>

    <section
      v-for="(p, i) in forecast.periods"
      :key="p.period.payday"
      class="card period"
      :class="{ current: i === 0 }"
    >
      <header>
        <div>
          <h3>
            {{ range(p.period.payday, p.period.end) }}
            <span v-if="i === 0" class="badge good">now</span>
            <span
              v-if="p.period.extraPaycheck"
              class="badge warn"
              title="Third paycheck this month"
            >
              extra paycheck
            </span>
          </h3>
          <div class="muted small">
            {{ p.items.length }} bill{{ p.items.length === 1 ? '' : 's' }}
            <template v-if="p.paidTotal > 0 && p.remaining > 0">
              · {{ money(p.remaining) }} left to pay</template
            >
            <template v-else-if="p.items.length && p.remaining === 0"> · all paid</template>
          </div>
        </div>
        <div class="num total">{{ money(p.total) }}</div>
      </header>
      <ul v-if="p.items.length">
        <OccurrenceRow
          v-for="item in p.items"
          :key="item.key"
          :item="item"
          :period-payday="p.period.payday"
        />
      </ul>
      <p v-else class="muted none">No bills this period.</p>
    </section>
  </template>
</template>

<style scoped>
.empty {
  padding: 32px;
  text-align: center;
  margin-bottom: 16px;
}
.empty p {
  margin: 8px 0 16px;
}
.period {
  margin-bottom: 16px;
  overflow: hidden;
}
.period.current {
  border-color: var(--accent);
}
.period.pastdue {
  border-color: var(--bad);
}
.period header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
}
.period h3 {
  font-size: 16px;
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.small {
  font-size: 13px;
}
.total {
  font-weight: 700;
  font-size: 18px;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.none {
  padding: 0 16px 14px;
  margin: 0;
  font-size: 14px;
}
</style>
