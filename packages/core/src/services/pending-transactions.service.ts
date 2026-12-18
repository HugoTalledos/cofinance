import { collection, doc, setDoc, deleteDoc, getDocs, query, where } from 'firebase/firestore'
import { useFirestoreDb, COLLECTIONS } from './firebase'
import { createTransaction } from './transactions.service'
import { getRecurringExpenses, updateRecurringExpense } from './recurring-expenses.service'
import type { ApiResponse, MerchantCategory, PendingTransaction, TransactionInput } from '../types'
import { extractMonthFromDate, getBillingPeriodRange, getCurrentTimestamp, parseDateString } from '../types'
import { isPaidInPeriod } from '../analytics/period'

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

/** Pendientes del usuario. Solo un where (sin índice compuesto); se ordena en memoria. */
export const getPendingTransactions = async (uid: string): Promise<ApiResponse<PendingTransaction[]>> => {
  const response = emptyResponse<PendingTransaction[]>()
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    const q = query(collection(db, COLLECTIONS.PENDING_TRANSACTIONS), where('capturedBy', '==', uid))
    const snapshot = await getDocs(q)
    const items = snapshot.docs.map(d => ({ ...d.data(), id: d.id })) as PendingTransaction[]
    // date desc y, dentro de la misma fecha, capturedAt desc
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
      await markRecurringPaid(pending.recurringExpenseId, input)
    } catch (error) {
      console.error('No se pudo marcar el gasto recurrente', error)
    }
  }

  if (!(await deletePendingDoc(pending.id))) {
    // Un reintento: si queda, el pendiente reaparece y el usuario puede descartarlo
    if (!(await deletePendingDoc(pending.id))) {
      console.error('No se pudo borrar el pendiente tras reintentar', pending.id)
    }
  }
  return response
}

/**
 * Marca el recurrente con la fecha del pago, salvo que ya tenga un pago más reciente.
 * Una marca manual (lista de control) del mismo periodo se reemplaza por el pago real.
 */
const markRecurringPaid = async (recurringId: string, input: TransactionInput): Promise<void> => {
  const list = await getRecurringExpenses()
  if (list.error || !list.data) {
    console.error('No se pudo leer el gasto recurrente; no se marca', list.error)
    return
  }
  const existing = list.data.find(r => r.id === recurringId)
  if (!existing) return
  const paidDate = parseDateString(input.date)
  const paidAt = paidDate.getTime()
  const replacesManualMark =
    existing.lastPaidManual === true && isPaidInPeriod(existing, getBillingPeriodRange(paidDate).periodKey)
  if (existing.lastPaidAt && existing.lastPaidAt > paidAt && !replacesManualMark) return
  const marked = await updateRecurringExpense(recurringId, {
    lastPaidAt: paidAt,
    lastPaidAmount: input.amount,
    lastPaidManual: false
  })
  if (marked.error) console.error('No se pudo marcar el gasto recurrente', marked.error)
}

const deletePendingDoc = async (id: string): Promise<boolean> => {
  try {
    const db = useFirestoreDb()
    if (!db) throw new Error('Firestore no disponible')
    await deleteDoc(doc(db, COLLECTIONS.PENDING_TRANSACTIONS, id))
    return true
  } catch (error) {
    console.error('No se pudo borrar el pendiente', error)
    return false
  }
}
