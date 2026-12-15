import { describe, it, expect } from 'vitest'
import { getBillingPeriodRange } from '@cofinance/core'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import { buildCategoryList, buildRecurringList, selectTransactions } from './listing'

const tx = (i: number, over: Partial<Transaction> = {}): Transaction => ({
  id: `t${i}`, userId: 'u1', username: 'hugo', categoryId: 'c1', categoryName: 'Comida',
  amount: 1000, description: `mov ${i}`, date: '2026-12-01', month: '2026-12', createdAt: 5, category: { x: 1 }, ...over
})
const cat = (id: string, over: Partial<Category> = {}): Category => ({
  id, userId: 'u1', name: id, budget: 100, createdAt: 0, ...over
})

describe('selectTransactions', () => {
  it('limita y reporta total y truncated', () => {
    const txs = Array.from({ length: 600 }, (_, i) => tx(i))
    const r = selectTransactions(txs, { limit: 500 }, [])
    expect(r.transactions).toHaveLength(500)
    expect(r.total).toBe(600)
    expect(r.truncated).toBe(true)
    expect(r.transactions[0].id).toBe('t0')
  })
  it('sin exceder el límite no trunca', () => {
    const r = selectTransactions([tx(1), tx(2)], { limit: 5 }, [])
    expect(r.truncated).toBe(false)
    expect(r.total).toBe(2)
  })
  it("type 'saving' devuelve solo egresos de categorías de ahorro", () => {
    const cats = [cat('c1'), cat('s1', { isSaving: true })]
    const txs = [tx(1), tx(2, { categoryId: 's1' }), tx(3, { categoryId: 's1', type: 'income' })]
    const r = selectTransactions(txs, { type: 'saving', limit: 10 }, cats)
    expect(r.transactions.map(t => t.id)).toEqual(['t2'])
  })
  it('filtra por tarjeta y categoría como filterHistory', () => {
    const txs = [tx(1, { creditCardId: 'k1' }), tx(2, { creditCardId: 'k2' }), tx(3, { categoryId: 'c9' })]
    expect(selectTransactions(txs, { creditCardId: 'k1', limit: 10 }, []).transactions.map(t => t.id)).toEqual(['t1'])
    expect(selectTransactions(txs, { categoryId: 'c9', limit: 10 }, []).transactions.map(t => t.id)).toEqual(['t3'])
  })
  it('TransactionOut omite campos internos y type por defecto es expense', () => {
    const [o] = selectTransactions([tx(1, { creditCardBank: 'B', sourcePocketName: 'P' })], { limit: 1 }, []).transactions
    expect(o).not.toHaveProperty('userId')
    expect(o).not.toHaveProperty('createdAt')
    expect(o).not.toHaveProperty('category')
    expect(o.type).toBe('expense')
    expect(o.creditCardBank).toBe('B')
    expect(o.sourcePocketName).toBe('P')
    expect(o.username).toBe('hugo')
  })
})

describe('buildCategoryList', () => {
  const cats = [cat('a'), cat('b', { archivedAt: 9 }), cat('s', { isSaving: true, openingBalance: 0, trackingStartDate: '2026-01-01' })]
  it('excluye archivadas por defecto', () => {
    expect(buildCategoryList(cats, false).map(c => c.id)).toEqual(['a', 's'])
  })
  it('incluye archivadas y marca flags', () => {
    const l = buildCategoryList(cats, true)
    expect(l.map(c => c.id)).toEqual(['a', 'b', 's'])
    expect(l[1].archived).toBe(true)
    expect(l[2]).toMatchObject({ isSaving: true, isPocket: true, archived: false })
    expect(l[0]).toMatchObject({ isSaving: false, isPocket: false })
  })
})

describe('buildRecurringList', () => {
  const paidAt = new Date('2026-12-05T12:00:00-05:00').getTime()
  const key = getBillingPeriodRange(new Date(paidAt)).periodKey
  const base = { userId: 'u1', categoryId: 'c1', categoryName: 'Servicios', createdAt: 0 }
  const rec: RecurringExpense[] = [
    { ...base, id: 'r1', name: 'Luz', fixedAmount: null, lastPaidAt: paidAt, lastPaidAmount: 84000 },
    { ...base, id: 'r2', name: 'Agua', fixedAmount: 5000, paymentMethod: 'credit_card', creditCardBank: 'B' }
  ]
  it('refleja isPaidInPeriod y variable', () => {
    const l = buildRecurringList(rec, key)
    expect(l[0]).toMatchObject({ id: 'r1', variable: true, amount: null, lastPaidAmount: 84000, paidThisPeriod: true, paymentMethod: null })
    expect(l[1]).toMatchObject({ amount: 5000, variable: false, lastPaidAmount: null, paidThisPeriod: false, paymentMethod: 'credit_card', creditCardBank: 'B' })
  })
})
