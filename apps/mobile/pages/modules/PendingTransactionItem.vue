<script setup lang="ts">
import type { PendingTransaction, RecurringExpense } from '@cofinance/core'

const props = defineProps<{ pending: PendingTransaction; recurring: RecurringExpense[] }>()
const emit = defineEmits<{ confirm: []; edit: []; discard: []; link: [recurringId: string | null] }>()

// Si el sugerido ya no existe (recurrente borrado), se muestra "Ninguno"
const selectedRecurring = computed(() => {
  const id = props.pending.recurringExpenseId
  return id && props.recurring.some(r => r.id === id) ? id : ''
})
const onRecurringChange = (event: Event) => {
  const value = (event.target as HTMLSelectElement).value
  emit('link', value || null)
}

const canConfirm = computed(() => Boolean(props.pending.suggestedCategoryId) && props.pending.amount !== null)
const methodLabel = computed(() =>
  props.pending.creditCardBank ? `Crédito · ${props.pending.creditCardBank}` : 'Débito'
)
</script>

<template>
  <article class="bg-surface-container rounded-xl p-4 flex flex-col gap-3">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-title-md text-on-surface truncate">{{ pending.description }}</p>
        <p class="text-label-md text-on-surface-variant">{{ pending.date }} · {{ methodLabel }}</p>
      </div>
      <p class="text-title-md font-semibold text-on-surface shrink-0">
        {{ pending.amount !== null ? formatCurrency(pending.amount) : 'Monto sin leer' }}
      </p>
    </div>
    <p v-if="pending.amount === null" class="text-[11px] text-on-surface-variant break-words">{{ pending.rawText }}</p>
    <p class="text-label-md text-on-surface-variant">{{ pending.suggestedCategoryName || 'Sin categoría' }}</p>
    <label v-if="recurring.length" class="flex items-center gap-2 text-label-md text-on-surface-variant">
      <span class="shrink-0">Recurrente</span>
      <select
        :value="selectedRecurring"
        class="flex-1 min-w-0 h-9 px-2 rounded-lg bg-white text-on-surface text-label-md border border-outline-variant"
        @change="onRecurringChange"
      >
        <option value="">Ninguno</option>
        <option v-for="r in recurring" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select>
    </label>
    <div class="flex gap-2">
      <button
        v-if="canConfirm"
        type="button"
        class="flex-1 h-10 bg-black text-white rounded-lg text-label-md font-semibold active:scale-[0.98] transition-transform"
        @click="$emit('confirm')"
      >
        Confirmar
      </button>
      <button
        type="button"
        class="flex-1 h-10 bg-white text-on-surface rounded-lg text-label-md font-semibold active:scale-[0.98] transition-transform"
        @click="$emit('edit')"
      >
        Editar
      </button>
      <button
        type="button"
        class="flex-1 h-10 text-on-surface-variant rounded-lg text-label-md active:scale-[0.98] transition-transform"
        @click="$emit('discard')"
      >
        Descartar
      </button>
    </div>
  </article>
</template>
