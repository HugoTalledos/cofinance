<script setup lang="ts">
import CardConsumption from '~/components/summary/CardConsumption.vue'
import PocketBalances from '~/components/summary/PocketBalances.vue'
import AppShell from '~/components/AppShell/AppShell.vue'
import { useSummary } from '~/composables/useSummary'
import { useRecurringExpenses } from '~/composables/useRecurringExpenses'
import { computeSummaryBar, formatBillingPeriodLabel, getCurrentBillingPeriodKey } from '@cofinance/core'

const {
  totalIncome,
  totalSpent,
  totalSaved,
  totalFromPockets,
  totalRemaining,
  fetchCurrentMonthSummary,
  currentMonth,
} = useSummary()
const { pendingTotal, fetchExpenses } = useRecurringExpenses()
const { count: pendingCount, available: captureAvailable, permissionGranted: capturePermissionGranted } = usePendingTransactions()

onMounted(async () => {
  await Promise.all([fetchCurrentMonthSummary(), fetchExpenses()])
})

const periodLabel = computed(() =>
  formatBillingPeriodLabel(currentMonth.value || getCurrentBillingPeriodKey())
)

const COLORS = {
  free: '#0F172A',
  pending: '#920028',
  spent: '#64748B',
  saved: '#059669',
}

// Libre = restante que no está comprometido en pagos recurrentes pendientes
const totalFree = computed(() => totalRemaining.value - pendingTotal.value)
const spentFromAvailable = computed(() => totalSpent.value - totalFromPockets.value)

// Barra sobre los ingresos: gastado de disponible + apartado + por pagar + libre
const barSegments = computed(() =>
  computeSummaryBar({
    income: totalIncome.value,
    spentFromAvailable: spentFromAvailable.value,
    saved: totalSaved.value,
    pending: pendingTotal.value,
  }).filter(segment => segment.value > 0)
)

const rows = computed(() => [
  { key: 'spent' as const, label: 'Gastado de disponible', value: spentFromAvailable.value },
  { key: 'saved' as const, label: 'Apartado', value: totalSaved.value },
  { key: 'pending' as const, label: 'Por pagar', value: pendingTotal.value },
  { key: 'free' as const, label: 'Libre', value: totalFree.value },
])

const SLIDE_HINTS = [
  'Desliza a la izquierda para ver tarjetas y bolsillos',
  'Desliza para ver tus bolsillos o volver al resumen',
  'Desliza a la derecha para volver a tarjetas y resumen',
]

const slides = ref<HTMLElement | null>(null)
const activeSlide = ref(0)
function goToSlide(index: number) { slides.value?.scrollTo({left: index * slides.value.clientWidth, behavior: 'smooth'}) }
function updateSlide() { if (slides.value) activeSlide.value = Math.round(slides.value.scrollLeft / slides.value.clientWidth) }

</script>

<template>
  <app-shell>
    <div ref="slides" class="flex overflow-x-auto snap-x snap-mandatory w-full min-w-0 items-start [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Resumen, tarjetas y bolsillos" @scroll.passive="updateSlide">
    <div class="w-full min-w-0 shrink-0 snap-start px-0.5">
    <section class="mt-2 bg-surface-container-lowest border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col">
      <span class="text-label-sm text-on-surface-variant uppercase">Libre para gastar</span>
      <span
        class="font-display font-bold tracking-tight tabular-nums leading-tight text-headline-lg"
        :class="totalFree >= 0 ? 'text-slate-900' : 'text-error'"
      >{{ formatCurrency(totalFree) }}</span>
      <span class="text-[11px] text-slate-500 mt-0.5">{{ periodLabel }} · de {{ formatCurrency(totalIncome) }} de ingresos</span>

      <div
        v-if="barSegments.length"
        class="flex h-4 w-full rounded-full overflow-hidden mt-4"
        role="img"
        aria-label="Reparto de los ingresos del periodo"
      >
        <span
          v-for="segment in barSegments"
          :key="segment.key"
          class="h-full"
          :style="{ width: `${(segment.value / totalIncome) * 100}%`, backgroundColor: COLORS[segment.key] }"
        />
      </div>

      <ul class="flex flex-col gap-1.5 mt-4">
        <li
          v-for="row in rows"
          :key="row.key"
          class="flex items-center justify-between px-2.5 py-2 rounded-lg border border-slate-100"
        >
          <span class="flex items-center gap-2 text-body-sm text-on-surface-variant">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: COLORS[row.key] }" />
            {{ row.label }}
          </span>
          <span
            class="text-body-md font-semibold tabular-nums"
            :class="row.value < 0 ? 'text-error' : 'text-slate-900'"
          >{{ formatCurrency(row.value) }}</span>
        </li>
        <li
          v-if="totalFromPockets > 0"
          class="flex items-center justify-between px-2.5 py-2 rounded-lg border border-emerald-100 bg-emerald-50"
        >
          <span class="text-body-sm text-on-surface-variant">+ Pagado con bolsillos</span>
          <span class="text-body-md font-semibold tabular-nums text-slate-900">{{ formatCurrency(totalFromPockets) }}</span>
        </li>
        <li class="flex items-center justify-between px-2.5 py-2 rounded-lg border border-slate-100">
          <span class="text-body-sm text-on-surface-variant">Gastaste en total</span>
          <span class="text-body-md font-semibold tabular-nums text-slate-900">{{ formatCurrency(totalSpent) }}</span>
        </li>
      </ul>
    </section>
    </div>
    <div class="w-full min-w-0 shrink-0 snap-start px-0.5 pt-2"><CardConsumption :period-key="currentMonth || getCurrentBillingPeriodKey()" :period-label="periodLabel" /></div>
    <div class="w-full min-w-0 shrink-0 snap-start px-0.5 pt-2"><PocketBalances /></div>
    </div>
    <div class="flex flex-col items-center gap-2 -mt-3"><div class="flex gap-3"><button v-for="(label,index) in ['Resumen','Tarjetas','Bolsillos']" :key="label" type="button" :aria-current="activeSlide===index ? 'true' : undefined" class="px-3 py-2 rounded-full text-label-sm" :class="activeSlide===index ? 'bg-primary-container text-white' : 'bg-surface-container text-on-surface-variant'" @click="goToSlide(index)">{{ label }}</button></div><p class="text-[11px] text-slate-500">{{ SLIDE_HINTS[activeSlide] }}</p></div>

    <NuxtLink
      v-if="captureAvailable && !capturePermissionGranted"
      to="/pendientes"
      class="w-full h-12 bg-surface-container text-on-surface rounded-lg text-body-md font-medium flex items-center justify-between px-4 active:scale-[0.98] transition-transform duration-150"
    >
      <span>Activar captura de pagos</span>
      <app-icon name="arrow-up-right" />
    </NuxtLink>

    <NuxtLink
      v-else-if="pendingCount > 0"
      to="/pendientes"
      class="w-full h-12 bg-surface-container text-on-surface rounded-lg text-body-md font-medium flex items-center justify-between px-4 active:scale-[0.98] transition-transform duration-150"
    >
      <span>{{ pendingCount === 1 ? '1 pago por confirmar' : `${pendingCount} pagos por confirmar` }}</span>
      <app-icon name="arrow-up-right" />
    </NuxtLink>

    <NuxtLink
      to="/registrar"
      class="w-full h-12 bg-black text-white rounded-lg text-body-md font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform duration-150 shadow-sm"
    >
      <app-icon name="add" />
      Registrar Movimiento
    </NuxtLink>
  </app-shell>
</template>
