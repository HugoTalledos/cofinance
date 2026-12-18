import { ref, computed, type Ref } from 'vue'
import {
  buildPendingTransaction,
  parseCapture,
  formatDateToString,
  createPendingTransactions,
  getPendingTransactions,
  deletePendingTransaction,
  confirmPendingTransaction,
  getMerchantCategories,
  getCreditCards,
  getRecurringExpenses,
  linkRecurring,
} from '@cofinance/core'
import type { CapturedNotification, EnrichContext, PendingTransaction, RecurringExpense, TransactionInput } from '@cofinance/core'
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
let notificationPermissionAsked = false

/**
 * Enriquece una captura; si el enriquecimiento falla, arma un pendiente mínimo
 * con lo que se pueda leer para que el pago nunca se pierda.
 */
const toPending = (item: CapturedNotification, ctx: EnrichContext, uid: string): PendingTransaction => {
  try {
    return buildPendingTransaction(item, ctx, uid)
  } catch (err) {
    console.error('No se pudo enriquecer una captura; se guarda sin sugerencias', err)
  }
  const title = item.title ?? ''
  const text = item.text ?? ''
  const minimal: PendingTransaction = {
    id: item.id,
    source: 'unknown',
    rawText: title + '\n' + text,
    amount: null,
    description: (title.trim() || text.trim()).slice(0, 60),
    date: formatDateToString(new Date(item.postTime || Date.now())),
    capturedAt: item.postTime || Date.now(),
    capturedBy: uid,
  }
  try {
    const parsed = parseCapture({ ...item, title, text })
    minimal.source = parsed.source
    minimal.amount = parsed.amount
    minimal.description = parsed.description
    minimal.date = parsed.date
    if (parsed.paymentMethod) minimal.paymentMethod = parsed.paymentMethod
  } catch (err) {
    console.error('No se pudo leer una captura; se guarda el texto crudo', err)
  }
  return minimal
}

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
      if (granted && !notificationPermissionAsked) {
        // Para el recordatorio diario; Android solo muestra el diálogo si aún puede
        notificationPermissionAsked = true
        await paymentCapture.requestNotificationPermission()
      }
    } catch (err) {
      error.value = errorMessage(err, 'Error al verificar el permiso')
    }
  }

  const enable = async (): Promise<void> => {
    if (!available) return
    try {
      // Primero el diálogo de notificaciones (en la app); luego se sale a Ajustes
      notificationPermissionAsked = true
      await paymentCapture.requestNotificationPermission()
      await paymentCapture.openPermissionSettings()
    } catch (err) {
      error.value = errorMessage(err, 'Error al activar la captura')
    }
  }

  const fetchPending = async (): Promise<void> => {
    const uid = user.value?.uid
    if (!uid) return
    loading.value = true
    try {
      const result = await getPendingTransactions(uid)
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
    const uid = user.value?.uid
    if (!uid) return
    try {
      const { items: drained } = await paymentCapture.drainQueue()
      const items = drained ?? []
      if (items.length > 0) {
        const [cards, recurring, merchants] = await Promise.all([
          getCreditCards(),
          getRecurringExpenses(),
          getMerchantCategories(),
        ])
        const failed = cards.error || recurring.error || merchants.error
        // Sin contexto no se guarda: las capturas siguen en la cola para el próximo intento
        if (failed) throw new Error(failed)

        const ctx: EnrichContext = {
          cards: cards.data || [],
          recurring: recurring.data || [],
          merchantCategories: merchants.data || {},
        }
        const built = items.map(item => toPending(item, ctx, uid))
        const saved = await createPendingTransactions(built)
        // Sin ack si falla el guardado: la cola nativa conserva las capturas
        if (saved.error) throw new Error(saved.error)

        await paymentCapture.ackQueue({ ids: saved.data || [] })
      }
    } catch (err) {
      error.value = errorMessage(err, 'Error al sincronizar pagos capturados')
    } finally {
      // Siempre: lo ya guardado se muestra y el contador queda al día
      await fetchPending()
      await updateBadgeCount()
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

  /** Cambia (solo en memoria) el recurrente al que corresponde un pendiente */
  const setRecurringLink = (id: string, recurring: Pick<RecurringExpense, 'id' | 'name'> | null): void => {
    pending.value = pending.value.map(p => (p.id === id ? linkRecurring(p, recurring) : p))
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
    setRecurringLink,
  }
}
