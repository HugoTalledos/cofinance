import { collection, doc, setDoc, deleteDoc, getDocs, query, orderBy } from 'firebase/firestore'
import { useFirestoreDb, COLLECTIONS } from './firebase'
import { createTransaction } from './transactions.service'
import { updateRecurringExpense } from './recurring-expenses.service'
import type { ApiResponse, MerchantCategory, PendingTransaction, TransactionInput } from '../types'
import { extractMonthFromDate, getCurrentTimestamp } from '../types'

const emptyResponse = <T>(): ApiResponse<T> => ({ data: null, error: null, loading: false })

/** Guarda las capturas usando su id como id del documento (idempotente) */
export const createPendingTransactions = async (
  items: PendingTransaction[]
): Promise<ApiResponse<string[]>> => {
  const response = emptyResponse<string[]>()
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    await Promise.all(
      items.map(item => setDoc(doc(db, COLLECTIONS.PENDING_TRANSACTIONS, item.id), item))
    )
    response.data = items.map(item => item.id)
  } catch (error) {
    response.error = error instanceof Error ? error.message : 'Error al guardar pendientes'
  }
  return response
}

export const getPendingTransactions = async (): Promise<ApiResponse<PendingTransaction[]>> => {
  const response = emptyResponse<PendingTransaction[]>()
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    const q = query(collection(db, COLLECTIONS.PENDING_TRANSACTIONS), orderBy('capturedAt', 'desc'))
    const snapshot = await getDocs(q)
    const items = snapshot.docs.map(d => ({ ...d.data(), id: d.id })) as PendingTransaction[]
    // Orden estable: conserva capturedAt desc dentro de la misma fecha
    response.data = items.sort((a, b) =>
      a.date === b.date ? b.capturedAt - a.capturedAt : a.date < b.date ? 1 : -1
    )
  } catch (error) {
    response.error = error instanceof Error ? error.message : 'Error al obtener pendientes'
  }
  return response
}

export const deletePendingTransaction = async (id: string): Promise<ApiResponse<boolean>> => {
  const response = emptyResponse<boolean>()
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    await deleteDoc(doc(db, COLLECTIONS.PENDING_TRANSACTIONS, id))
    response.data = true
  } catch (error) {
    response.error = error instanceof Error ? error.message : 'Error al eliminar pendiente'
  }
  return response
}

export const getMerchantCategories = async (): Promise<ApiResponse<Record<string, MerchantCategory>>> => {
  const response = emptyResponse<Record<string, MerchantCategory>>()
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    const snapshot = await getDocs(collection(db, COLLECTIONS.MERCHANT_CATEGORIES))
    const result: Record<string, MerchantCategory> = {}
    snapshot.docs.forEach(d => { result[d.id] = d.data() as MerchantCategory })
    response.data = result
  } catch (error) {
    response.error = error instanceof Error ? error.message : 'Error al obtener categorías de comercios'
  }
  return response
}

/**
 * Confirma un pendiente: crea la transacción y, ya con ella creada, recuerda la
 * categoría del comercio, marca el recurrente y borra el pendiente. Los pasos
 * posteriores a la transacción no hacen fallar la confirmación (se registran).
 */
export const confirmPendingTransaction = async (
  pending: PendingTransaction,
  input: TransactionInput
): Promise<ApiResponse<string>> => {
  const response = emptyResponse<string>()
  const created = await createTransaction({ ...input, month: extractMonthFromDate(input.date) })
  if (created.error || !created.data) {
    response.error = created.error ?? 'Error al crear la transacción'
    return response
  }
  response.data = created.data

  const db = useFirestoreDb()

  if (pending.merchantKey && input.categoryId) {
    try {
      if (!db) throw new Error('Firestore no disponible')
      const memory: MerchantCategory = {
        categoryId: input.categoryId,
        categoryName: input.categoryName,
        updatedAt: getCurrentTimestamp()
      }
      await setDoc(doc(db, COLLECTIONS.MERCHANT_CATEGORIES, pending.merchantKey), memory)
    } catch (error) {
      console.error('No se pudo recordar la categoría del comercio', error)
    }
  }

  if (pending.recurringExpenseId) {
    try {
      const marked = await updateRecurringExpense(pending.recurringExpenseId, {
        lastPaidAt: getCurrentTimestamp(),
        lastPaidAmount: input.amount
      })
      if (marked.error) console.error('No se pudo marcar el gasto recurrente', marked.error)
    } catch (error) {
      console.error('No se pudo marcar el gasto recurrente', error)
    }
  }

  try {
    if (!db) throw new Error('Firestore no disponible')
    await deleteDoc(doc(db, COLLECTIONS.PENDING_TRANSACTIONS, pending.id))
  } catch (error) {
    console.error('No se pudo borrar el pendiente', error)
  }
  return response
}
