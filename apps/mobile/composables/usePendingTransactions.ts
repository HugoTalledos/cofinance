import { ref, computed, type Ref } from 'vue'
import {
  buildPendingTransaction,
  createPendingTransactions,
  getPendingTransactions,
  deletePendingTransaction,
  confirmPendingTransaction,
  getMerchantCategories,
  getCreditCards,
  getRecurringExpenses,
} from '@cofinance/core'
import type { PendingTransaction, TransactionInput } from '@cofinance/core'
import { useAuth } from '~/composables/useLogin'
import { useSummary } from '~/composables/useSummary'
import { paymentCapture, isCaptureAvailable } from '~/utils/paymentCapture'

const pending: Ref<PendingTransaction[]> = ref([])
const loading: Ref<boolean> = ref(false)
const error: Ref<string | null> = ref(null)
const permissionGranted: Ref<boolean> = ref(false)
const count = computed(() => pending.value.length)
const available = isCaptureAvailable()

let syncPromise: Promise<void> | null = null

const errorMessage = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : fallback

export const usePendingTransactions = () => {
  const { user } = useAuth()
  const { refreshSummary } = useSummary()

  const updateBadgeCount = async () => {
    if (!available) return
    try {
      await paymentCapture.setPendingCount({ count: pending.value.length })
    } catch (err) {
      console.warn('No se pudo actualizar el contador de pendientes', err)
    }
  }

  const checkPermission = async (): Promise<void> => {
    if (!available) return
    try {
      const { granted } = await paymentCapture.isPermissionGranted()
      permissionGranted.value = granted
    } catch (err) {
      error.value = errorMessage(err, 'Error al verificar el permiso')
    }
  }

  const enable = async (): Promise<void> => {
    if (!available) return
    try {
      await paymentCapture.openPermissionSettings()
      await paymentCapture.requestNotificationPermission()
    } catch (err) {
      error.value = errorMessage(err, 'Error al activar la captura')
    }
  }

  const fetchPending = async (): Promise<void> => {
    loading.value = true
    try {
      const result = await getPendingTransactions()
      if (result.error) {
        error.value = result.error
        return
      }
      pending.value = result.data || []
    } catch (err) {
      error.value = errorMessage(err, 'Error al cargar pendientes')
    } finally {
      loading.value = false
    }
  }

  const runSync = async (): Promise<void> => {
    error.value = null
    try {
      const { items } = await paymentCapture.drainQueue()
      if (items.length > 0) {
        const [cards, recurring, merchants] = await Promise.all([
          getCreditCards(),
          getRecurringExpenses(),
          getMerchantCategories(),
        ])
        const failed = cards.error || recurring.error || merchants.error
        if (failed) throw new Error(failed)

        const ctx = {
          cards: cards.data || [],
          recurring: recurring.data || [],
          merchantCategories: merchants.data || {},
        }
        const built = items.map(item => buildPendingTransaction(item, ctx))
        const saved = await createPendingTransactions(built)
        if (saved.error) throw new Error(saved.error)

        await paymentCapture.ackQueue({ ids: saved.data || [] })
      }
      await fetchPending()
      await updateBadgeCount()
    } catch (err) {
      error.value = errorMessage(err, 'Error al sincronizar pagos capturados')
    }
  }

  const sync = (): Promise<void> => {
    if (!available || !user.value) return Promise.resolve()
    if (syncPromise) return syncPromise
    syncPromise = runSync().finally(() => {
      syncPromise = null
    })
    return syncPromise
  }

  const removeLocal = (id: string) => {
    pending.value = pending.value.filter(p => p.id !== id)
  }

  const confirm = async (p: PendingTransaction, input: TransactionInput): Promise<boolean> => {
    error.value = null
    try {
      const result = await confirmPendingTransaction(p, input)
      if (result.error) {
        error.value = result.error
        return false
      }
      removeLocal(p.id)
      await updateBadgeCount()
      await refreshSummary()
      return true
    } catch (err) {
      error.value = errorMessage(err, 'Error al confirmar el pago')
      return false
    }
  }

  const discard = async (id: string): Promise<boolean> => {
    error.value = null
    try {
      const result = await deletePendingTransaction(id)
      if (result.error) {
        error.value = result.error
        return false
      }
      removeLocal(id)
      await updateBadgeCount()
      return true
    } catch (err) {
      error.value = errorMessage(err, 'Error al descartar el pago')
      return false
    }
  }

  return {
    pending,
    count,
    loading,
    error,
    available,
    permissionGranted,
    checkPermission,
    enable,
    sync,
    fetchPending,
    confirm,
    discard,
  }
}
