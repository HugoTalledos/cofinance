import { buildCategoryComparison, computePeriodTotals } from '@cofinance/core'
import type { Category, CategoryComparisonRow, Transaction } from '@cofinance/core'
import type { PeriodInfo } from './types'

export interface CategoryLine { categoryId: string; name: string; isSaving: boolean; spent: number; budget: number | null; percentUsed: number | null }
export interface PeriodSummary { period: PeriodInfo; income: number; spent: number; saved: number; fromPockets: number; remaining: number; byCategory: CategoryLine[] }

/** Resumen de un periodo: totales y detalle por categoría (mayor gasto primero). */
export const buildPeriodSummary = (period: PeriodInfo, txs: Transaction[], categories: Category[]): PeriodSummary => {
  const totals = computePeriodTotals(txs, categories)
  const byId = new Map(categories.map(c => [c.id, c]))
  const fallbackName = new Map(txs.map(t => [t.categoryId, t.categoryName]))
  const byCategory: CategoryLine[] = Object.entries(totals.spentByCategory)
    .map(([categoryId, spent]) => {
      const c = byId.get(categoryId)
      const budget = c && c.budget > 0 ? c.budget : null
      return {
        categoryId,
        name: c?.name ?? fallbackName.get(categoryId) ?? categoryId,
        isSaving: c?.isSaving === true,
        spent,
        budget,
        percentUsed: budget ? (spent / budget) * 100 : null
      }
    })
    .sort((a, b) => b.spent - a.spent)
  const { income, spent, saved, fromPockets, remaining } = totals
  return { period, income, spent, saved, fromPockets, remaining, byCategory }
}

export interface SpendingTrends {
  periods: Array<{ period: PeriodInfo; income: number; spent: number; saved: number; remaining: number }>
  averages: { income: number; spent: number; saved: number; monthlyCushion: number }
  categoryChanges: CategoryComparisonRow[]
}

/** Tendencias sobre periodos cerrados, del más antiguo al más reciente. */
export const buildSpendingTrends = (
  closed: Array<{ period: PeriodInfo; txs: Transaction[] }>,
  categories: Category[]
): SpendingTrends => {
  const periods = closed.map(({ period, txs }) => {
    const { income, spent, saved, remaining } = computePeriodTotals(txs, categories)
    return { period, income, spent, saved, remaining }
  })
  const avg = (pick: (p: (typeof periods)[number]) => number): number =>
    periods.length ? Math.round(periods.reduce((s, p) => s + pick(p), 0) / periods.length) : 0
  const income = avg(p => p.income)
  const spent = avg(p => p.spent)
  const saved = avg(p => p.saved)
  const last = closed[closed.length - 1]
  const prev = closed[closed.length - 2]
  return {
    periods,
    averages: { income, spent, saved, monthlyCushion: income - (spent + saved) },
    categoryChanges: last ? buildCategoryComparison(last.txs, prev?.txs ?? [], categories) : []
  }
}
