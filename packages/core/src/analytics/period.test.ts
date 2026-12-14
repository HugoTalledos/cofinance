import { describe, expect, it } from 'vitest'
import type { Category, RecurringExpense, Transaction } from '../types'
import {
  buildCategoryComparison,
  buildSpendingRanking,
  computePeriodTotals,
  computeSummaryBar,
  getSpendingTransactions,
  isPaidInPeriod,
  percentChange,
} from './period'

let seq = 0
const tx = (o: Partial<Transaction>): Transaction => ({
  id: `t${seq++}`,
  userId: 'u',
  username: 'u',
  categoryId: 'food',
  categoryName: 'Comida',
  amount: 0,
  description: '',
  date: '2026-10-25',
  month: '2026-10',
  type: 'expense',
  createdAt: 0,
  ...o,
})
const cat = (o: Partial<Category> & { id: string }): Category => ({
  userId: 'u',
  name: o.id,
  budget: 0,
  createdAt: 0,
  ...o,
})

const cats = [
  cat({ id: 'food', name: 'Comida', icon: 'f', budget: 1000 }),
  cat({ id: 'rent', name: 'Arriendo', budget: 0 }),
  cat({ id: 'savings', name: 'Ahorro', isSaving: true }),
]
const inc = (amount: number) => tx({ type: 'income', categoryId: '', amount })
const exp = (categoryId: string, amount: number, o: Partial<Transaction> = {}) =>
  tx({ categoryId, amount, ...o })
const expNoType = (categoryId: string, amount: number) => {
  const t = exp(categoryId, amount)
  delete t.type
  return t
}

describe('computePeriodTotals', () => {
  it('separa ingresos, gastado y apartado', () => {
    expect(
      computePeriodTotals([inc(500), exp('food', 100), exp('savings', 50), expNoType('rent', 20)], cats)
    ).toEqual({ income: 500, spent: 120, saved: 50, fromPockets: 0, remaining: 330, spentByCategory: { food: 100, savings: 50, rent: 20 } })
  })
  it('cuenta como gastado un egreso sin categoryId pero no lo agrupa', () => {
    const r = computePeriodTotals([exp('', 30)], cats)
    expect(r.spent).toBe(30)
    expect(r.spentByCategory).toEqual({})
  })
  it('computePeriodTotals cuenta como ahorro una categoría de ahorro archivada', () => {
    const archived = [...cats, cat({ id: 'old-save', name: 'Viejo ahorro', isSaving: true, archivedAt: 1 })]
    const r = computePeriodTotals([exp('old-save', 40)], archived)
    expect(r.saved).toBe(40)
    expect(r.spent).toBe(0)
  })
})

describe('getSpendingTransactions', () => {
  const list = [
    inc(900),
    exp('food', 10),
    exp('food', 20, { creditCardId: 'nu' }),
    exp('savings', 30),
    exp('savings', 40, { creditCardId: 'nu' }),
  ]
  it('sin tarjeta devuelve egresos no-ahorro', () => {
    expect(getSpendingTransactions(list, cats, null).map(t => t.amount)).toEqual([10, 20])
  })
  it('excluye egresos sin tarjeta cuando hay tarjeta', () => {
    expect(getSpendingTransactions(list, cats, 'nu').map(t => t.amount)).toEqual([20])
  })
  it('excluye categorías de ahorro aunque tengan la tarjeta', () => {
    expect(getSpendingTransactions(list, cats, 'nu').some(t => t.categoryId === 'savings')).toBe(false)
  })
})

describe('percentChange', () => {
  it('calcula la variación', () => expect(percentChange(150, 100)).toBe(50))
  it('null si previo es 0', () => expect(percentChange(50, 0)).toBeNull())
  it('null si previo es negativo', () => expect(percentChange(50, -10)).toBeNull())
})

describe('buildCategoryComparison', () => {
  it('combina ambos periodos y ordena por current desc', () => {
    const rows = buildCategoryComparison(
      [exp('food', 100)],
      [exp('food', 80), exp('rent', 40)],
      cats
    )
    expect(rows).toEqual([
      { categoryId: 'food', name: 'Comida', icon: 'f', current: 100, previous: 80, change: 25 },
      { categoryId: 'rent', name: 'Arriendo', icon: undefined, current: 0, previous: 40, change: -100 },
    ])
  })
  it('usa categoryName si la categoría no existe', () => {
    const rows = buildCategoryComparison([exp('gone', 5, { categoryName: 'Viejo' })], [], cats)
    expect(rows[0].name).toBe('Viejo')
  })
})

describe('buildSpendingRanking', () => {
  it('top 4 con presupuesto solo si budget > 0', () => {
    const rows = buildCategoryComparison([exp('food', 100), exp('rent', 50)], [], cats)
    const ranking = buildSpendingRanking(rows, cats)
    expect(ranking[0]).toMatchObject({ categoryId: 'food', budget: 1000, percentUsed: 10 })
    expect(ranking[1]).toMatchObject({ categoryId: 'rent', budget: null, percentUsed: null })
  })
  it('limita al top indicado', () => {
    const many = Array.from({ length: 6 }, (_, i) => exp(`c${i}`, 10 + i))
    expect(buildSpendingRanking(buildCategoryComparison(many, [], cats), cats)).toHaveLength(4)
  })
  it('excluye filas con current 0', () => {
    const rows = buildCategoryComparison([], [exp('food', 80)], cats)
    expect(buildSpendingRanking(rows, cats)).toEqual([])
  })
})

describe('isPaidInPeriod', () => {
  it('pagado dentro del periodo', () =>
    expect(isPaidInPeriod({ lastPaidAt: new Date(2026, 9, 25).getTime() } as RecurringExpense, '2026-10')).toBe(true))
  it('pagado antes del corte cae en el periodo anterior', () =>
    expect(isPaidInPeriod({ lastPaidAt: new Date(2026, 9, 20).getTime() } as RecurringExpense, '2026-10')).toBe(false))
  it('sin lastPaidAt', () => expect(isPaidInPeriod({} as RecurringExpense, '2026-10')).toBe(false))
})

describe('gastos desde bolsillos', () => {
  const withPockets = [...cats, cat({ id: 'old', name: 'Viejo', isSaving: true, archivedAt: 1 })]
  it('cuentan como gastado pero no bajan el restante', () => {
    const t = computePeriodTotals([
      inc(6_000_000),
      tx({ amount: 2_100_000 }),
      tx({ amount: 800_000, paymentMethod: 'debit_card', sourcePocketId: 'savings' }),
      tx({ amount: 1_000_000, categoryId: 'savings' }),
    ], withPockets)
    expect(t).toMatchObject({ spent: 2_900_000, saved: 1_000_000, fromPockets: 800_000, remaining: 2_900_000 })
  })
  it('un egreso a categoría de ahorro con origen no es gasto desde bolsillo', () => {
    const t = computePeriodTotals([tx({ amount: 100, categoryId: 'savings', sourcePocketId: 'old' })], withPockets)
    expect(t).toMatchObject({ fromPockets: 0, saved: 100, remaining: -100 })
  })
  it('un bolsillo archivado sigue contando', () => {
    const t = computePeriodTotals([tx({ amount: 50, sourcePocketId: 'old' })], withPockets)
    expect(t.fromPockets).toBe(50)
  })
})

describe('computeSummaryBar', () => {
  it('reparte los ingresos en orden', () => {
    const bar = computeSummaryBar({ income: 6e6, spentFromAvailable: 2.1e6, saved: 1e6, pending: 7e5 })
    expect(bar.map(s => s.key)).toEqual(['spent', 'saved', 'pending', 'free'])
    expect(bar.map(s => s.value)).toEqual([2.1e6, 1e6, 7e5, 2.2e6])
  })
  it('sin ingresos no hay barra', () => {
    expect(computeSummaryBar({ income: 0, spentFromAvailable: 10, saved: 0, pending: 0 })).toEqual([])
  })
  it('recorta si los egresos superan los ingresos', () => {
    const bar = computeSummaryBar({ income: 100, spentFromAvailable: 80, saved: 50, pending: 30 })
    expect(bar.reduce((a, s) => a + s.value, 0)).toBe(100)
    expect(bar.find(s => s.key === 'free')?.value ?? 0).toBe(0)
    expect(bar.find(s => s.key === 'saved')?.value).toBe(20)
  })
})
