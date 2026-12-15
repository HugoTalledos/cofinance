import { describe, it, expect } from 'vitest'
import type { Category, Transaction } from '@cofinance/core'
import type { PeriodInfo } from './types'
import { buildPeriodSummary, buildSpendingTrends } from './period'

const cat = (id: string, name: string, budget: number, isSaving = false): Category =>
  ({ id, userId: 'u', name, budget, createdAt: 0, isSaving })

const tx = (categoryId: string, amount: number, type: Transaction['type'] = 'expense', date = '2026-11-10'): Transaction =>
  ({ id: `${categoryId}-${amount}-${type}`, userId: 'u', username: 'x', categoryId, categoryName: categoryId, amount, description: '', date, month: date.slice(0, 7), type, createdAt: 0 })

const period = (key: string): PeriodInfo => ({ key, label: key, startDate: `${key}-01`, endDate: `${key}-28` })

const categories = [cat('food', 'Comida', 400_000), cat('fun', 'Ocio', 0), cat('save', 'Ahorro', 0, true)]

describe('buildPeriodSummary', () => {
  it('budget 0 → budget y percentUsed null', () => {
    const s = buildPeriodSummary(period('2026-11'), [tx('fun', 50_000)], categories)
    const line = s.byCategory.find(l => l.categoryId === 'fun')!
    expect(line.budget).toBeNull()
    expect(line.percentUsed).toBeNull()
  })
  it('calcula percentUsed y ordena por gasto descendente', () => {
    const s = buildPeriodSummary(period('2026-11'), [tx('fun', 50_000), tx('food', 300_000), tx('save', 10_000)], categories)
    expect(s.byCategory.map(l => l.categoryId)).toEqual(['food', 'fun', 'save'])
    expect(s.byCategory[0]).toMatchObject({ spent: 300_000, budget: 400_000, percentUsed: 75, isSaving: false })
    expect(s.byCategory[2].isSaving).toBe(true)
  })
  it('incluye totales del periodo', () => {
    const s = buildPeriodSummary(period('2026-11'), [tx('x', 1_000_000, 'income'), tx('food', 300_000)], categories)
    expect(s).toMatchObject({ income: 1_000_000, spent: 300_000, saved: 0, remaining: 700_000 })
  })
})

describe('buildSpendingTrends', () => {
  const mk = (key: string, income: number, spent: number, saved: number) => ({
    period: period(key),
    txs: [tx('x', income, 'income'), tx('food', spent), ...(saved ? [tx('save', saved)] : [])]
  })
  it('promedia y mantiene orden cronológico', () => {
    const t = buildSpendingTrends(
      [mk('2026-09', 3_000_000, 2_000_000, 0), mk('2026-10', 4_000_000, 2_000_000, 500_000), mk('2026-11', 5_000_000, 2_000_000, 1_000_000)],
      categories
    )
    expect(t.averages).toEqual({ income: 4_000_000, spent: 2_000_000, saved: 500_000, monthlyCushion: 1_500_000 })
    expect(t.periods.map(p => p.period.key)).toEqual(['2026-09', '2026-10', '2026-11'])
  })
  it('con un solo periodo, categoryChanges tiene previous 0 y change null', () => {
    const t = buildSpendingTrends([mk('2026-11', 1_000_000, 200_000, 0)], categories)
    const row = t.categoryChanges.find(r => r.categoryId === 'food')!
    expect(row.previous).toBe(0)
    expect(row.change).toBeNull()
  })
  it('sin periodos devuelve ceros sin lanzar', () => {
    const t = buildSpendingTrends([], categories)
    expect(t.periods).toEqual([])
    expect(t.averages).toEqual({ income: 0, spent: 0, saved: 0, monthlyCushion: 0 })
    expect(t.categoryChanges).toEqual([])
  })
})
