import { beforeEach, it, expect, vi } from 'vitest'
import { getTransactions, getTransactionsWhereIn } from './transactions.service'
import { getPocketBalances } from './pockets.service'
import type { Category } from '../types'
vi.mock('./transactions.service', () => ({ getTransactions: vi.fn(), getTransactionsWhereIn: vi.fn() }))
const pocket = (id: string, trackingStartDate: string): Category => ({ id, userId: 'u', name: id, budget: 0, createdAt: 0, isSaving: true, openingBalance: 100, trackingStartDate })
const ok = (data: unknown[]) => ({ data: data as any, error: null, loading: false })
beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

it('lee solo aportes y gastos desde bolsillos, desde la fecha más antigua', async () => {
  vi.mocked(getTransactionsWhereIn).mockImplementation(async (field) =>
    field === 'categoryId'
      ? ok([{ id: 'd', categoryId: 'a', amount: 50, date: '2026-11-02T05:00:00.000Z', type: 'expense' }])
      : ok([{ id: 'w', categoryId: 'car', sourcePocketId: 'b', amount: 30, date: '2026-10-05', type: 'expense' }]))
  const r = await getPocketBalances([pocket('a', '2026-10-01'), pocket('b', '2026-09-01'), { ...pocket('c', '2026-01-01'), openingBalance: undefined }], '2026-11-02')
  expect(getTransactionsWhereIn).toHaveBeenCalledWith('categoryId', ['a', 'b'], '2026-09-01')
  expect(getTransactionsWhereIn).toHaveBeenCalledWith('sourcePocketId', ['a', 'b'], '2026-09-01')
  expect(getTransactions).not.toHaveBeenCalled()
  expect(r.data).toEqual({ a: 150, b: 70 })
})

it('un movimiento que aparece en ambas consultas cuenta una vez', async () => {
  const both = { id: 'x', categoryId: 'a', sourcePocketId: 'a', amount: 10, date: '2026-10-05', type: 'expense' }
  vi.mocked(getTransactionsWhereIn).mockResolvedValue(ok([both]))
  const r = await getPocketBalances([pocket('a', '2026-10-01')], '2026-11-02')
  expect(r.data).toEqual({ a: 110 })
})

it('si falta un índice vuelve a la consulta amplia', async () => {
  vi.mocked(getTransactionsWhereIn).mockResolvedValue({ data: null, error: 'The query requires an index', loading: false })
  vi.mocked(getTransactions).mockResolvedValue(ok([{ id: 'd', categoryId: 'a', amount: 50, date: '2026-10-05', type: 'expense' }]))
  const r = await getPocketBalances([pocket('a', '2026-10-01')], '2026-11-02')
  expect(getTransactions).toHaveBeenCalledWith({ dateFrom: '2026-10-01' })
  expect(console.warn).toHaveBeenCalled()
  expect(r.data).toEqual({ a: 150 })
})

it('sin bolsillos configurados no consulta', async () => {
  const r = await getPocketBalances([{ ...pocket('a', '2026-10-01'), openingBalance: undefined }], '2026-11-02')
  expect(getTransactionsWhereIn).not.toHaveBeenCalled()
  expect(getTransactions).not.toHaveBeenCalled()
  expect(r).toEqual({ data: {}, error: null, loading: false })
})

it('propaga el error si también falla la consulta amplia', async () => {
  vi.mocked(getTransactionsWhereIn).mockResolvedValue({ data: null, error: 'índice', loading: false })
  vi.mocked(getTransactions).mockResolvedValue({ data: null, error: 'sin red', loading: false })
  const r = await getPocketBalances([pocket('a', '2026-10-01')], '2026-11-02')
  expect(r).toEqual({ data: null, error: 'sin red', loading: false })
})
