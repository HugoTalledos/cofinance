import type { Category, Transaction } from '../types'
import { isCardConfigured } from '../cards/balance'
import { formatDateToString } from '../types/helpers'

const isExpense = (tx: Transaction): boolean => (tx.type ?? 'expense') === 'expense'

/** Un bolsillo es una categoría de ahorro con saldo inicial y fecha de inicio válidos */
export const isPocketConfigured = (category: Category): boolean =>
  category.isSaving === true &&
  isCardConfigured({ id: category.id, bank: '', createdAt: 0, openingBalance: category.openingBalance, trackingStartDate: category.trackingStartDate })

/**
 * Día civil local del movimiento. Un ISO completo (registrar.vue guarda toISOString)
 * se convierte a la fecha local: de noche en Colombia el ISO ya es del día siguiente.
 */
const localDay = (date: string): string =>
  date.includes('T') ? formatDateToString(new Date(date)) : date.slice(0, 10)

/**
 * Saldo inicial + aportes (egresos en la categoría) − gastos pagados desde el bolsillo,
 * entre trackingStartDate y today (días locales). Un egreso hacia otra categoría de ahorro
 * no resta aunque tenga origen: sería un traspaso, fuera de alcance. `categories` permite
 * reconocer esas categorías de ahorro.
 */
export const computePocketBalance = (
  pocket: Category,
  transactions: Transaction[],
  today: string,
  categories: Category[] = []
): number | null => {
  if (!isPocketConfigured(pocket)) return null
  const start = pocket.trackingStartDate!
  const savingIds = new Set(categories.filter(c => c.isSaving).map(c => c.id))
  return transactions.reduce((balance, tx) => {
    const day = localDay(tx.date)
    if (day < start || day > today || !isExpense(tx)) return balance
    if (tx.categoryId === pocket.id) return balance + tx.amount
    if (tx.sourcePocketId === pocket.id && !savingIds.has(tx.categoryId)) return balance - tx.amount
    return balance
  }, pocket.openingBalance!)
}

/** Bolsillos que se ofrecen como origen: activos, de ahorro y configurados */
export const selectablePockets = (categories: Category[]): Category[] =>
  categories
    .filter(c => c.archivedAt == null && isPocketConfigured(c))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
