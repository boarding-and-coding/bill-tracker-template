<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useBudgetStore } from '@/stores/budget'
import { generatePayPeriods } from '@/lib/forecast'
import { formatLong, parseISO } from '@/lib/dates'
import type { Settings } from '@/lib/types'

const budget = useBudgetStore()
const form = reactive<Settings>({ ...budget.settings })
const saved = ref(false)

// Fill the form once Firestore data arrives (or changes from another tab).
watch(
  () => budget.settings,
  (s) => Object.assign(form, s),
)

const notFriday = computed(
  () => !!form.payAnchorDate && new Date(parseISO(form.payAnchorDate)).getUTCDay() !== 5,
)

const preview = computed(() =>
  form.payAnchorDate && form.payIntervalDays > 0
    ? generatePayPeriods(form.payAnchorDate, form.payIntervalDays, budget.today, 4)
    : [],
)

async function save() {
  await budget.saveSettings({
    payAnchorDate: form.payAnchorDate,
    payIntervalDays: Number(form.payIntervalDays),
    horizonPeriods: Number(form.horizonPeriods),
  })
  saved.value = true
  setTimeout(() => (saved.value = false), 2000)
}
</script>

<template>
  <h1>Settings</h1>
  <form class="card settings" @submit.prevent="save">
    <h3>Pay schedule</h3>
    <div class="grid">
      <label class="field">
        A recent (or upcoming) payday
        <input v-model="form.payAnchorDate" type="date" required />
        <span v-if="notFriday" class="hint warn">That's not a Friday. Double-check the date.</span>
      </label>
      <label class="field">
        Days between paychecks
        <input v-model.number="form.payIntervalDays" type="number" min="1" required />
      </label>
      <label class="field">
        Pay periods to show
        <input v-model.number="form.horizonPeriods" type="number" min="1" max="26" required />
      </label>
    </div>

    <div v-if="preview.length" class="preview muted">
      Next paydays:
      <span v-for="p in preview" :key="p.payday" class="badge">{{ formatLong(p.payday) }}</span>
    </div>

    <div class="buttons">
      <span v-if="saved" class="badge good">Saved</span>
      <button class="btn primary">Save</button>
    </div>
  </form>
</template>

<style scoped>
h1 {
  margin-bottom: 16px;
}
.settings {
  padding: 20px;
}
h3 {
  margin-bottom: 12px;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 16px;
}
.hint {
  font-weight: 400;
}
.warn {
  color: var(--warn);
}
.preview {
  margin-top: 16px;
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 14px;
}
.buttons {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
}
@media (max-width: 560px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
