<script setup lang="ts">
/**
 * Monthly amount column chart for one bill. Single series, so no legend box; the card title
 * names it. Every value is also in the history table below the chart (the table view).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { MonthPoint } from '@/lib/history'
import { money } from '@/lib/format'

const props = defineProps<{
  points: MonthPoint[]
  /** Optional reference line, e.g. a fixed bill's expected amount. */
  reference?: number | null
}>()

const HEIGHT = 220
const M = { top: 22, right: 8, bottom: 26, left: 48 }
const MAX_BAR = 24
const RADIUS = 4
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const root = ref<HTMLDivElement | null>(null)
const width = ref(600)
const hovered = ref<number | null>(null)
let observer: ResizeObserver | null = null

onMounted(() => {
  if (!root.value) return
  width.value = root.value.clientWidth || 600
  observer = new ResizeObserver(([entry]) => {
    if (entry) width.value = entry.contentRect.width
  })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(raw))
  const n = raw / pow
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow
}

const innerW = computed(() => Math.max(0, width.value - M.left - M.right))
const innerH = HEIGHT - M.top - M.bottom

const scale = computed(() => {
  const values = props.points.map((p) => p.amount ?? 0)
  if (props.reference) values.push(props.reference)
  const max = Math.max(...values, 1)
  const step = niceStep(max / 4)
  const top = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v)
  return { top, ticks }
})

const y = (v: number) => M.top + innerH - (v / scale.value.top) * innerH
const band = computed(() => innerW.value / Math.max(1, props.points.length))
const barW = computed(() => Math.min(MAX_BAR, band.value * 0.6))
const cx = (i: number) => M.left + band.value * (i + 0.5)

/** Column with a rounded data end and a square baseline. */
function columnPath(i: number, v: number): string {
  const x0 = cx(i) - barW.value / 2
  const x1 = x0 + barW.value
  const base = y(0)
  const top = y(v)
  const r = Math.min(RADIUS, barW.value / 2, base - top)
  return `M${x0},${base} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${base} Z`
}

function monthLabel(key: string, withYear: boolean): string {
  const [yr, m] = key.split('-')
  const name = MONTHS[Number(m) - 1]
  return withYear ? `${name} '${yr!.slice(2)}` : name!
}

/** Show every k-th month label so they never collide; always include January (with year). */
const labelEvery = computed(() => Math.max(1, Math.ceil(44 / band.value)))
const xLabels = computed(() =>
  props.points
    .map((p, i) => ({ i, key: p.month }))
    .filter(({ i }) => (props.points.length - 1 - i) % labelEvery.value === 0)
    .map(({ i, key }) => ({
      x: cx(i),
      text: monthLabel(key, i === 0 || key.endsWith('-01')),
    })),
)

const latestIndex = computed(() => {
  for (let i = props.points.length - 1; i >= 0; i--) if (props.points[i]!.amount != null) return i
  return -1
})

function tickLabel(v: number): string {
  return v >= 10_000 ? `$${Math.round(v / 1000)}K` : `$${v.toLocaleString()}`
}

function fullMonth(key: string): string {
  const [yr, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]} ${yr}`
}

function aria(p: MonthPoint): string {
  return `${fullMonth(p.month)}: ${p.amount == null ? 'nothing recorded' : money(p.amount)}`
}

const tooltip = computed(() => {
  if (hovered.value == null) return null
  const p = props.points[hovered.value]!
  const x = Math.min(Math.max(cx(hovered.value), 70), width.value - 70)
  const top = p.amount == null ? y(0) : y(p.amount)
  return {
    x,
    top,
    month: fullMonth(p.month),
    value: p.amount == null ? 'Nothing recorded' : money(p.amount),
  }
})
</script>

<template>
  <div ref="root" class="chart" @pointerleave="hovered = null">
    <svg :width="width" :height="HEIGHT" role="img" aria-label="Amount per month">
      <!-- gridlines + y ticks -->
      <g class="grid">
        <template v-for="t in scale.ticks" :key="t">
          <line :x1="M.left" :x2="width - M.right" :y1="y(t)" :y2="y(t)" />
          <text :x="M.left - 8" :y="y(t)" dy="0.32em" text-anchor="end">{{ tickLabel(t) }}</text>
        </template>
      </g>

      <!-- columns -->
      <template v-for="(p, i) in points" :key="p.month">
        <path
          v-if="p.amount != null && p.amount > 0"
          :d="columnPath(i, p.amount)"
          class="col"
          :class="{ hot: hovered === i }"
        />
      </template>

      <!-- expected-amount reference -->
      <g v-if="reference" class="ref">
        <line :x1="M.left" :x2="width - M.right" :y1="y(reference)" :y2="y(reference)" />
        <text :x="M.left + 4" :y="y(reference) - 6" text-anchor="start">
          Expected {{ money(reference) }}
        </text>
      </g>

      <!-- value on the latest column's cap -->
      <text
        v-if="latestIndex >= 0 && hovered == null"
        class="cap"
        :x="cx(latestIndex)"
        :y="y(points[latestIndex]!.amount!) - 6"
        text-anchor="middle"
      >
        {{ money(points[latestIndex]!.amount!) }}
      </text>

      <!-- x labels -->
      <g class="xlabels">
        <text v-for="l in xLabels" :key="l.x" :x="l.x" :y="HEIGHT - 6" text-anchor="middle">
          {{ l.text }}
        </text>
      </g>

      <!-- hit targets: the whole band, bigger than the mark -->
      <rect
        v-for="(p, i) in points"
        :key="'hit' + p.month"
        class="hit"
        :x="M.left + band * i"
        :y="M.top"
        :width="band"
        :height="innerH"
        tabindex="0"
        :aria-label="aria(p)"
        @pointerenter="hovered = i"
        @focus="hovered = i"
        @blur="hovered = null"
      />
    </svg>

    <div
      v-if="tooltip"
      class="tip"
      :style="{ left: tooltip.x + 'px', top: tooltip.top + 'px' }"
      role="status"
    >
      <div class="tip-month">{{ tooltip.month }}</div>
      <div class="tip-value">{{ tooltip.value }}</div>
    </div>
  </div>
</template>

<style scoped>
.chart {
  position: relative;
  width: 100%;
}
svg {
  display: block;
  overflow: visible;
}
.grid line {
  stroke: var(--border);
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.grid text,
.xlabels text {
  fill: var(--muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.col {
  fill: var(--accent);
  transition: filter 0.1s;
}
.col.hot {
  filter: brightness(1.2);
}
.ref line {
  stroke: var(--muted);
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.ref text {
  fill: var(--muted);
  font-size: 11px;
}
.cap {
  fill: var(--text);
  font-size: 12px;
  font-weight: 600;
}
.hit {
  fill: transparent;
  outline: none;
}
.hit:focus-visible {
  stroke: var(--accent);
  stroke-width: 1;
}
.tip {
  position: absolute;
  transform: translate(-50%, calc(-100% - 10px));
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
  padding: 6px 10px;
  pointer-events: none;
  white-space: nowrap;
  font-size: 13px;
}
.tip-month {
  color: var(--muted);
  font-size: 12px;
}
.tip-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
