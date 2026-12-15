import { computePeriodTotals, isPaidInPeriod, isPocketConfigured } from '@cofinance/core'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import type { CardStatus, LiquiditySnapshot, PendingRecurring, PeriodInfo, PocketStatus } from './types'

const NOTES = [
  'La deuda de tarjetas ya está descontada del restante (las compras con crédito cuentan como gasto al registrarse); se informa aparte y no se resta del neto.',
  'El saldo inicial de cada tarjeta (openingBalance) es deuda previa al seguimiento que nunca pasó por el restante.'
]

/** Bolsillos = todas las categorías de ahorro (también archivadas). Sin configurar → saldo null. */
export const buildPocketStatuses = (
  categories: Category[],
  balances: Record<string, number> | null
): PocketStatus[] =>
  categories.filter(c => c.isSaving).map(c => {
    const configured = isPocketConfigured(c)
    return {
      id: c.id,
      name: c.name,
      bank: c.bank ?? null,
      configured,
      archived: c.archivedAt != null,
      balance: configured && balances ? (balances[c.id] ?? null) : null
    }
  })

const toPending = (e: RecurringExpense): PendingRecurring => ({
  id: e.id,
  name: e.name,
  categoryName: e.categoryName,
  amount: e.fixedAmount ?? e.lastPaidAmount ?? null,
  estimated: e.fixedAmount == null,
  paymentMethod: e.paymentMethod ?? null,
  creditCardBank: e.creditCardBank ?? null
})

export const buildLiquiditySnapshot = (input: {
  period: PeriodInfo
  periodTransactions: Transaction[]
  categories: Category[]
  pocketBalances: Record<string, number> | null
  cards: CardStatus[] | null
  recurring: RecurringExpense[]
}): LiquiditySnapshot => {
  const { period, categories } = input
  const { remaining } = computePeriodTotals(input.periodTransactions, categories)

  const pockets = buildPocketStatuses(categories, input.pocketBalances)
  const pocketsTotal = pockets.reduce((s, p) => s + (p.balance ?? 0), 0)

  const savingIds = new Set(categories.filter(c => c.isSaving).map(c => c.id))
  const pending = input.recurring.filter(e => !isPaidInPeriod(e, period.key))
  const pendingRecurring = pending.filter(e => !savingIds.has(e.categoryId)).map(toPending)
  const pendingSavingContributions = pending.filter(e => savingIds.has(e.categoryId)).map(toPending)

  const committed = pendingRecurring.reduce((s, e) => s + (e.amount ?? 0), 0)
  const committedHasUnknownAmounts = pendingRecurring.some(e => e.amount == null)

  const cashNow = remaining + pocketsTotal
  const cards = input.cards ?? []
  const unavailable: string[] = []
  if (!input.pocketBalances) unavailable.push('pockets')
  if (!input.cards) unavailable.push('cards')

  return {
    period,
    remaining,
    pockets,
    pocketsTotal,
    pendingRecurring,
    pendingSavingContributions,
    committed,
    committedHasUnknownAmounts,
    cashNow,
    net: cashNow - committed,
    cards,
    cardDebtTotal: cards.reduce((s, c) => s + (c.debt ?? 0), 0),
    unavailable,
    notes: [...NOTES]
  }
}
