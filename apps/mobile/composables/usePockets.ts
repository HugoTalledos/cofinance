import { ref, type Ref } from 'vue'
import { activeCategories, cardToday, getCategories, getPocketBalances, selectablePockets } from '@cofinance/core'
import type { Category } from '@cofinance/core'

// Estado compartido entre el formulario y la slide del inicio
const pockets: Ref<Category[]> = ref([])
const savingCategories: Ref<Category[]> = ref([])
const balances: Ref<Record<string, number>> = ref({})
const loading: Ref<boolean> = ref(false)
const error: Ref<string | null> = ref(null)

// Caché de sesión: el inicio se monta a menudo y los saldos cambian solo al registrar movimientos
const CACHE_MS = 5 * 60 * 1000
let lastLoadedAt = 0
let inFlight: Promise<void> | null = null

/**
 * Bolsillos (categorías de ahorro configuradas) y sus saldos. Solo lectura:
 * la configuración se hace desde la web.
 */
export const usePockets = () => {
  /** Carga bolsillos y saldos. Sin `force`, reutiliza lo cargado hace menos de 5 minutos. */
  const fetchPockets = (options: { force?: boolean } = {}): Promise<void> => {
    if (inFlight) return inFlight
    if (!options.force && lastLoadedAt && Date.now() - lastLoadedAt < CACHE_MS) return Promise.resolve()
    inFlight = load().finally(() => { inFlight = null })
    return inFlight
  }

  const load = async (): Promise<void> => {
    loading.value = true
    error.value = null
    try {
      const cats = await getCategories()
      if (cats.error) throw new Error(cats.error)
      const all = cats.data ?? []
      pockets.value = selectablePockets(all)
      savingCategories.value = activeCategories(all)
        .filter(c => c.isSaving)
        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      // Todas las categorías: las de ahorro sin configurar también sirven para descartar traspasos
      const result = await getPocketBalances(all, cardToday())
      if (result.error) throw new Error(result.error)
      balances.value = result.data ?? {}
      lastLoadedAt = Date.now()
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'No se pudieron cargar los bolsillos'
    } finally {
      loading.value = false
    }
  }

  return { pockets, savingCategories, balances, loading, error, fetchPockets }
}
