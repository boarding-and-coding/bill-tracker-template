<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { BillInput } from '@/lib/types'
import { monthName } from '@/lib/format'

const props = defineProps<{ initial: BillInput; isNew: boolean }>()
const emit = defineEmits<{ save: [BillInput]; cancel: []; delete: [] }>()

const form = reactive<BillInput>({ ...props.initial })
const flexible = ref(
  props.initial.frequency === 'once'
    ? props.initial.windowEndDate != null
    : props.initial.windowEndDay != null,
)
const recurring = computed(() => form.frequency !== 'once')
const days = Array.from({ length: 31 }, (_, i) => i + 1)
const months = Array.from({ length: 12 }, (_, i) => i + 1)

function submit() {
  const out: BillInput = { ...form, name: form.name.trim(), amount: Number(form.amount) }
  if (recurring.value) {
    out.dueDate = null
    out.windowEndDate = null
    out.windowEndDay = flexible.value ? (form.windowEndDay ?? form.dueDay) : null
  } else {
    out.windowEndDay = null
    out.windowEndDate = flexible.value ? form.windowEndDate || form.dueDate : null
  }
  out.endDate = form.endDate || null
  emit('save', out)
}
</script>

<template>
  <form class="bill-form" @submit.prevent="submit">
    <div class="grid">
      <label class="field span2">
        Name
        <input v-model="form.name" required placeholder="e.g. Mortgage" />
      </label>
      <label class="field">
        Amount
        <input v-model.number="form.amount" type="number" step="0.01" min="0" required />
      </label>
      <label class="field">
        Amount type
        <select v-model="form.amountType">
          <option value="fixed">Fixed</option>
          <option value="estimated">Varies (estimate from history)</option>
        </select>
      </label>

      <label class="field">
        How often
        <select v-model="form.frequency">
          <option value="monthly">Monthly</option>
          <option value="quarterly">Quarterly</option>
          <option value="semiannual">Every 6 months</option>
          <option value="yearly">Yearly</option>
          <option value="once">One-time</option>
        </select>
      </label>
      <label v-if="recurring && form.frequency !== 'monthly'" class="field">
        Due in month
        <select v-model.number="form.anchorMonth">
          <option v-for="m in months" :key="m" :value="m">{{ monthName(m) }}</option>
        </select>
      </label>

      <label class="check span2">
        <input v-model="flexible" type="checkbox" />
        Can be paid any time in a range (e.g. 1st–15th)
      </label>

      <template v-if="recurring">
        <label class="field">
          {{ flexible ? 'Window opens on day' : 'Due on day' }}
          <select v-model.number="form.dueDay">
            <option v-for="d in days" :key="d" :value="d">{{ d }}</option>
          </select>
        </label>
        <label v-if="flexible" class="field">
          Window closes on day
          <select v-model.number="form.windowEndDay">
            <option v-for="d in days" :key="d" :value="d">{{ d }}</option>
          </select>
        </label>
      </template>
      <template v-else>
        <label class="field">
          {{ flexible ? 'Earliest date' : 'Due date' }}
          <input v-model="form.dueDate" type="date" required />
        </label>
        <label v-if="flexible" class="field">
          Latest date
          <input v-model="form.windowEndDate" type="date" required />
        </label>
      </template>

      <label v-if="flexible" class="field span2">
        Which paycheck pays it
        <select v-model="form.paycheckRule">
          <option value="latest">Last paycheck before the deadline</option>
          <option value="earliest">First paycheck that can cover it</option>
          <option value="balance">Whichever paycheck has fewer bills ($)</option>
        </select>
        <span class="hint">You can still move any single month on the Pay periods screen.</span>
      </label>

      <label class="field">
        Category
        <input v-model="form.category" placeholder="Housing, Utilities…" />
      </label>
      <label class="check">
        <input v-model="form.autopay" type="checkbox" />
        Autopay
      </label>

      <template v-if="recurring">
        <label class="field">
          Starts
          <input v-model="form.startDate" type="date" required />
        </label>
        <label class="field">
          Ends (optional)
          <input v-model="form.endDate" type="date" />
        </label>
      </template>

      <label class="field span2">
        Notes
        <textarea v-model="form.notes" rows="2" />
      </label>
      <label v-if="!isNew" class="check span2">
        <input v-model="form.active" type="checkbox" />
        Active (uncheck to pause without deleting)
      </label>
    </div>

    <div class="buttons">
      <button v-if="!isNew" type="button" class="btn danger" @click="emit('delete')">Delete</button>
      <span class="spacer" />
      <button type="button" class="btn" @click="emit('cancel')">Cancel</button>
      <button class="btn primary">{{ isNew ? 'Add bill' : 'Save' }}</button>
    </div>
  </form>
</template>

<style scoped>
.bill-form {
  padding: 16px;
}
.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px 16px;
}
.span2 {
  grid-column: span 2;
}
.hint {
  font-weight: 400;
  font-size: 12px;
}
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  align-self: end;
  padding-bottom: 8px;
}
.buttons {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.spacer {
  flex: 1;
}
@media (max-width: 560px) {
  .grid {
    grid-template-columns: 1fr;
  }
  .span2 {
    grid-column: auto;
  }
}
</style>
