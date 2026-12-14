<script setup lang="ts">
import { useAuth } from '~/composables/useLogin'
import { usePendingTransactions } from '~/composables/usePendingTransactions'
import { paymentCapture } from '~/utils/paymentCapture'

const { authLoading, user } = useAuth()
const emulatorHost = Boolean(useRuntimeConfig().public.firestoreEmulatorHost)
const { available, checkPermission, sync } = usePendingTransactions()

const syncCaptures = async () => {
  if (!user.value) return
  await checkPermission()
  await sync()
  if (!available) return
  try {
    const { target } = await paymentCapture.consumeLaunchTarget()
    if (target === 'pendientes') await navigateTo('/pendientes')
  } catch (err) {
    console.warn('No se pudo consumir el destino de lanzamiento', err)
  }
}

const onVisibilityChange = () => {
  if (document.visibilityState === 'visible') syncCaptures()
}

watch(user, (current) => {
  if (current) syncCaptures()
}, { immediate: true })

onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibilityChange))
</script>

<template>
  <div>
    <app-loading-screen v-if="authLoading" />
    <NuxtPage v-else />
    <span
      v-if="emulatorHost"
      class="fixed top-1 right-1 z-[9999] pointer-events-none rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide bg-amber-400 text-black"
    >
      EMULADOR
    </span>
  </div>
</template>
