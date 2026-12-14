import type { Category, Transaction } from '../types'
import { isCardConfigured } from '../cards/balance'

const isExpense = (tx: Transaction): boolean => (tx.type ?? 'expense') === 'expense'

/** Un bolsillo es una categoría de ahorro con saldo inicial y fecha de inicio válidos */
export const isPocketConfigured = (category: Category): boolean =>
  category.isSaving === true &&
  isCardConfigured({ id: category.id, bank: '', createdAt: 0, openingBalance: category.openingBalance, trackingStartDate: category.trackingStartDate })

/**
 * Saldo inicial + aportes (egresos en la categoría) − gastos pagados desde el bolsillo,
 * entre trackingStartDate y today. Las fechas se comparan por día (admite ISO completo).
 */
export const computePocketBalance = (pocket: Category, transactions: Transaction[], today: string): number | null => {
  if (!isPocketConfigured(pocket)) return null
  const start = pocket.trackingStartDate!
  return transactions.reduce((balance, tx) => {
    const day = tx.date.slice(0, 10)
    if (day < start || day > today || !isExpense(tx)) return balance
    if (tx.categoryId === pocket.id) return balance + tx.amount
    if (tx.sourcePocketId === pocket.id) return balance - tx.amount
    return balance
  }, pocket.openingBalance!)
}

/** Bolsillos que se ofrecen como origen: activos, de ahorro y configurados */
export const selectablePockets = (categories: Category[]): Category[] =>
  categories
    .filter(c => c.archivedAt == null && isPocketConfigured(c))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
