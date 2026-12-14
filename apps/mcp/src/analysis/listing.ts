import { filterHistory, isPaidInPeriod, isPocketConfigured } from '@cofinance/core'
import type { Category, HistoryFilters, RecurringExpense, Transaction } from '@cofinance/core'

export interface TransactionQuery {
  type?: 'expense' | 'income' | 'card_payment' | 'saving'
  categoryId?: string
  creditCardId?: string
  limit: number
}

/** Movimiento expuesto al cliente: sin campos internos (userId, createdAt, category). */
export interface TransactionOut {
  id: string
  date: string
  description: string
  amount: number
  type: 'expense' | 'income' | 'card_payment'
  categoryId: string
  categoryName: string
  paymentMethod: string | null
  creditCardBank: string | null
  sourcePocketName: string | null
  username: string
}

const toOut = (t: Transaction): TransactionOut => ({
  id: t.id,
  date: t.date,
  description: t.description,
  amount: t.amount,
  type: t.type ?? 'expense',
  categoryId: t.categoryId,
  categoryName: t.categoryName,
  paymentMethod: t.paymentMethod ?? null,
  creditCardBank: t.creditCardBank ?? null,
  sourcePocketName: t.sourcePocketName ?? null,
  username: t.username
})

/** Filtra con el mismo criterio que el historial de la app y limita; total = coincidencias antes del límite. */
export const selectTransactions = (
  txs: Transaction[],
  q: TransactionQuery,
  categories: Category[]
): { transactions: TransactionOut[]; total: number; truncated: boolean } => {
  const filters: HistoryFilters = {
    search: '',
    categoryId: q.categoryId ?? null,
    payment: q.creditCardId ? { kind: 'card', creditCardId: q.creditCardId } : { kind: 'all' },
    type: q.type ?? 'all'
  }
  const filtered = filterHistory(txs, filters, categories)
  return {
    transactions: filtered.slice(0, q.limit).map(toOut),
    total: filtered.length,
    truncated: filtered.length > q.limit
  }
}

export const buildCategoryList = (categories: Category[], includeArchived: boolean) =>
  categories
    .filter(c => includeArchived || c.archivedAt == null)
    .map(c => ({
      id: c.id,
      name: c.name,
      budget: c.budget ?? null,
      isSaving: !!c.isSaving,
      isPocket: !!c.isSaving && isPocketConfigured(c),
      archived: c.archivedAt != null
    }))

export const buildRecurringList = (recurring: RecurringExpense[], periodKey: string) =>
  recurring.map(e => ({
    id: e.id,
    name: e.name,
    categoryName: e.categoryName,
    amount: e.fixedAmount,
    variable: e.fixedAmount == null,
    paymentMethod: e.paymentMethod ?? null,
    creditCardBank: e.creditCardBank ?? null,
    lastPaidAmount: e.lastPaidAmount ?? null,
    paidThisPeriod: isPaidInPeriod(e, periodKey)
  }))
