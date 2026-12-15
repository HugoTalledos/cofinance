import { describe, it, expect } from 'vitest'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import { buildLiquiditySnapshot, buildPocketStatuses } from './liquidity'
import { buildCardStatus } from './cards'

const period = { key: '2026-11', label: 'x', startDate: '2026-11-24', endDate: '2026-12-23' }
const cat = (o: Partial<Category> & { id: string; name: string }): Category =>
  ({ userId: 'u', budget: 0, createdAt: 0, ...o })
const categories: Category[] = [
  cat({ id: 'mercado', name: 'Mercado' }),
  cat({ id: 'ahorro', name: 'Ahorro', isSaving: true, openingBalance: 0, trackingStartDate: '2026-01-01', bank: 'Nu' }),
  cat({ id: 'viejo', name: 'Viejo', isSaving: true, openingBalance: 0, trackingStartDate: '2026-01-01', archivedAt: 1 })
]
const tx = (o: Partial<Transaction>): Transaction =>
  ({ id: 't', userId: 'u', username: 'u', categoryId: '', categoryName: '', amount: 0, description: '', date: '2026-12-01', month: '2026-12', createdAt: 0, ...o })
const txs: Transaction[] = [
  tx({ type: 'income', amount: 4_000_000 }),
  tx({ categoryId: 'mercado', categoryName: 'Mercado', amount: 1_000_000 }),
  tx({ categoryId: 'ahorro', categoryName: 'Ahorro', amount: 500_000 })
]
const rec = (o: Partial<RecurringExpense>): RecurringExpense =>
  ({ id: 'r', userId: 'u', name: 'Arriendo', fixedAmount: 1_200_000, categoryId: 'mercado', categoryName: 'Mercado', createdAt: 0, ...o })
const balances = { ahorro: 2_000_000, viejo: 300_000 }
const cards = [buildCardStatus({ id: 'c', bank: 'B', createdAt: 0, openingBalance: 0, trackingStartDate: '2026-01-01' }, 800_000)]
const snap = (recurring: RecurringExpense[], over: object = {}) =>
  buildLiquiditySnapshot({ period, periodTransactions: txs, categories, pocketBalances: balances, cards, recurring, ...over })

describe('buildLiquiditySnapshot', () => {
  it('net = remaining + bolsillos − pendientes; la deuda de tarjeta no resta', () => {
    const s = snap([rec({})])
    expect(s.remaining).toBe(2_500_000)
    expect(s.cashNow).toBe(4_800_000)
    expect(s.committed).toBe(1_200_000)
    expect(s.net).toBe(3_600_000)
    expect(s.cardDebtTotal).toBe(800_000)
    expect(s.notes).toHaveLength(2)
  })
  it('bolsillo archivado con saldo suma y se marca', () => {
    const s = snap([])
    expect(s.pockets.find(p => p.id === 'viejo')?.archived).toBe(true)
    expect(s.pocketsTotal).toBe(2_300_000)
  })
  it('recurrente de aporte a bolsillo va aparte', () => {
    const s = snap([rec({ id: 'a', categoryId: 'ahorro', categoryName: 'Ahorro' })])
    expect(s.pendingSavingContributions.map(e => e.id)).toEqual(['a'])
    expect(s.pendingRecurring).toEqual([])
    expect(s.committed).toBe(0)
  })
  it('recurrente pagado en el periodo no cuenta', () => {
    const s = snap([rec({ lastPaidAt: new Date(2026, 10, 30).getTime() })])
    expect(s.pendingRecurring).toEqual([])
    expect(s.committed).toBe(0)
  })
  it('variable con último pago se estima', () => {
    const s = snap([rec({ fixedAmount: null, lastPaidAmount: 90_000 })])
    expect(s.pendingRecurring[0]).toMatchObject({ amount: 90_000, estimated: true })
    expect(s.committed).toBe(90_000)
  })
  it('variable nunca pagado no suma 0 en silencio', () => {
    const s = snap([rec({ fixedAmount: null })])
    expect(s.pendingRecurring[0].amount).toBeNull()
    expect(s.committedHasUnknownAmounts).toBe(true)
  })
  it('piezas no disponibles', () => {
    const s = snap([], { pocketBalances: null, cards: null })
    expect(s.unavailable).toEqual(expect.arrayContaining(['pockets', 'cards']))
    expect(s.pocketsTotal).toBe(0)
  })
})

describe('buildPocketStatuses', () => {
  it('incluye archivados, banco y saldo null si no configurado o sin balances', () => {
    const withUnconfigured = [...categories, cat({ id: 'x', name: 'X', isSaving: true })]
    const p = buildPocketStatuses(withUnconfigured, balances)
    expect(p.map(q => q.id)).toEqual(['ahorro', 'viejo', 'x'])
    expect(p[0]).toMatchObject({ bank: 'Nu', archived: false, configured: true, balance: 2_000_000 })
    expect(p[1].archived).toBe(true)
    expect(p[2]).toMatchObject({ configured: false, balance: null, bank: null })
    expect(buildPocketStatuses(categories, null).every(q => q.balance === null)).toBe(true)
  })
})
