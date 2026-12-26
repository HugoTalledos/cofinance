<script setup lang="ts">
defineEmits<{ enable: [] }>()
</script>

<template>
  <div class="bg-surface-container rounded-xl p-4 flex flex-col gap-3">
    <p class="text-body-md text-on-surface">
      Cofinance lee solo las notificaciones de pago de Nu, Nequi y RappiCard, y los SMS de Bancoomeva y Bancolombia. Las demás se ignoran y no se guardan.
    </p>
    <button
      type="button"
      class="h-12 bg-black text-white rounded-xl text-title-md active:scale-[0.98] transition-transform"
      @click="$emit('enable')"
    >
      Activar
    </button>
  </div>
</template>
