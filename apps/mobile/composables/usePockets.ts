import { ref, type Ref } from 'vue'
import { activeCategories, cardToday, getCategories, getPocketBalances, selectablePockets } from '@cofinance/core'
import type { Category } from '@cofinance/core'

// Estado compartido entre el formulario y la slide del inicio
const pockets: Ref<Category[]> = ref([])
const savingCategories: Ref<Category[]> = ref([])
const balances: Ref<Record<string, number>> = ref({})
const loading: Ref<boolean> = ref(false)
const error: Ref<string | null> = ref(null)

/**
 * Bolsillos (categorías de ahorro configuradas) y sus saldos. Solo lectura:
 * la configuración se hace desde la web.
 */
export const usePockets = () => {
  const fetchPockets = async (): Promise<void> => {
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
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'No se pudieron cargar los bolsillos'
    } finally {
      loading.value = false
    }
  }

  return { pockets, savingCategories, balances, loading, error, fetchPockets }
}
