import {
  cardToday, computeCardBalance, formatBillingPeriodLabel, getBillingPeriodRangeFromKey,
  getCardTrackingTransactions, getCategories, getCreditCards, getPocketBalances,
  getRecurringExpenses, getTransactions, isCardConfigured
} from '@cofinance/core'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import { buildCardStatus } from '../analysis/cards'
import type { CardStatus, PeriodInfo } from '../analysis/types'

/** Desenvuelve la respuesta de un service; lanza con su mensaje si falló. */
const unwrap = <T>(r: { data: T | null; error: string | null }): T => {
  if (r.error || r.data == null) throw new Error(r.error ?? 'Respuesta vacía')
  return r.data
}

export const today = (): string => cardToday()

export const periodInfo = (key: string): PeriodInfo => {
  const range = getBillingPeriodRangeFromKey(key)
  return { key, label: formatBillingPeriodLabel(key), startDate: range.startDate, endDate: range.endDate }
}

/** Misma consulta que usa la app para un periodo. */
export const loadPeriodTransactions = async (key: string): Promise<Transaction[]> => {
  const range = getBillingPeriodRangeFromKey(key)
  return unwrap(await getTransactions({ dateFrom: range.startDate, dateTo: range.endDate }))
}

/** Movimientos entre dos fechas (YYYY-MM-DD, inclusivas). */
export const loadTransactionsRange = async (dateFrom: string, dateTo: string): Promise<Transaction[]> =>
  unwrap(await getTransactions({ dateFrom, dateTo }))

export const loadCategories = async (): Promise<Category[]> => unwrap(await getCategories())

export const loadRecurring = async (): Promise<RecurringExpense[]> => unwrap(await getRecurringExpenses())

export const loadPocketBalances = async (categories: Category[], todayStr: string): Promise<Record<string, number>> =>
  unwrap(await getPocketBalances(categories, todayStr))

export const loadCardStatuses = async (todayStr: string): Promise<CardStatus[]> => {
  const cards = unwrap(await getCreditCards())
  return Promise.all(cards.map(async card => {
    if (!isCardConfigured(card)) return buildCardStatus(card, null)
    const txs = unwrap(await getCardTrackingTransactions(card, todayStr))
    return buildCardStatus(card, computeCardBalance(card, txs, todayStr))
  }))
}
