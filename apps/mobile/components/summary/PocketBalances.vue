<script setup lang="ts">
import { usePockets } from '~/composables/usePockets'

const { pockets, savingCategories, balances, loading, error, fetchPockets } = usePockets()

onMounted(() => fetchPockets())

const configuredIds = computed(() => new Set(pockets.value.map(p => p.id)))
const unconfigured = computed(() => savingCategories.value.filter(c => !configuredIds.value.has(c.id)))
const total = computed(() => pockets.value.reduce((sum, p) => sum + (balances.value[p.id] ?? 0), 0))
</script>

<template>
  <section class="bg-surface-container-lowest border border-slate-200 rounded-xl p-5 shadow-sm flex flex-col h-full" aria-label="Bolsillos">
    <h2 class="text-label-sm text-on-surface-variant uppercase">Bolsillos</h2>
    <p v-if="loading && !pockets.length" role="status" class="py-16 text-center">Cargando bolsillos…</p>
    <div v-else-if="error" role="alert" class="py-10 text-center text-error">
      <p>{{ error }}</p>
      <button type="button" class="underline mt-3" @click="fetchPockets({ force: true })">Reintentar</button>
    </div>
    <template v-else>
      <p v-if="!pockets.length" class="py-6 text-body-sm text-on-surface-variant">Configura tus bolsillos desde Categorías en la web</p>
      <ul class="flex flex-col gap-1.5 mt-3">
        <li
          v-for="pocket in pockets"
          :key="pocket.id"
          class="flex items-center justify-between px-2.5 py-2 rounded-lg border border-slate-100"
        >
          <span class="text-body-sm text-on-surface truncate">{{ pocket.icon }} {{ pocket.name }}<span v-if="pocket.bank" class="text-on-surface-variant"> · {{ pocket.bank }}</span></span>
          <span
            class="text-body-md font-semibold tabular-nums"
            :class="(balances[pocket.id] ?? 0) < 0 ? 'text-error' : 'text-slate-900'"
          >{{ formatCurrency(balances[pocket.id] ?? 0) }}</span>
        </li>
        <li
          v-for="category in unconfigured"
          :key="category.id"
          class="flex items-center justify-between px-2.5 py-2 rounded-lg border border-slate-100 opacity-50"
        >
          <span class="text-body-sm text-on-surface truncate">{{ category.icon }} {{ category.name }}</span>
          <span class="text-body-sm text-on-surface-variant">Sin configurar</span>
        </li>
        <li
          v-if="pockets.length"
          class="flex items-center justify-between px-2.5 py-2 rounded-lg bg-surface-container-low"
        >
          <span class="text-body-sm font-medium text-on-surface">Total en bolsillos</span>
          <span
            class="text-body-md font-semibold tabular-nums"
            :class="total < 0 ? 'text-error' : 'text-slate-900'"
          >{{ formatCurrency(total) }}</span>
        </li>
      </ul>
    </template>
  </section>
</template>
