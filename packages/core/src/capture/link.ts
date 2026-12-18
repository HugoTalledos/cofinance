import type { PendingTransaction, RecurringExpense } from '../types'

/** Copia del pendiente vinculada al recurrente indicado, o sin vínculo si es null */
export function linkRecurring(
  p: PendingTransaction,
  r: Pick<RecurringExpense, 'id' | 'name'> | null
): PendingTransaction {
  const { recurringExpenseId: _id, recurringExpenseName: _name, ...rest } = p
  return r ? { ...rest, recurringExpenseId: r.id, recurringExpenseName: r.name } : rest
}
