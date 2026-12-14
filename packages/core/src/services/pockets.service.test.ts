import { beforeEach, it, expect, vi } from 'vitest'
import { getTransactions } from './transactions.service'
import { getPocketBalances } from './pockets.service'
import type { Category } from '../types'
vi.mock('./transactions.service', () => ({ getTransactions: vi.fn() }))
const pocket = (id: string, trackingStartDate: string): Category => ({ id, userId: 'u', name: id, budget: 0, createdAt: 0, isSaving: true, openingBalance: 100, trackingStartDate })
beforeEach(() => vi.resetAllMocks())

it('consulta una vez desde la fecha más antigua y sin dateTo', async () => {
  vi.mocked(getTransactions).mockResolvedValue({ data: [{ categoryId: 'a', amount: 50, date: '2026-11-02T05:00:00.000Z', type: 'expense' }] as any, error: null, loading: false })
  const r = await getPocketBalances([pocket('a', '2026-10-01'), pocket('b', '2026-09-01'), { ...pocket('c', '2026-01-01'), openingBalance: undefined }], '2026-11-02')
  expect(getTransactions).toHaveBeenCalledTimes(1)
  expect(getTransactions).toHaveBeenCalledWith({ dateFrom: '2026-09-01' })
  expect(r.data).toEqual({ a: 150, b: 100 })
})

it('sin bolsillos configurados no consulta', async () => {
  const r = await getPocketBalances([{ ...pocket('a', '2026-10-01'), openingBalance: undefined }], '2026-11-02')
  expect(getTransactions).not.toHaveBeenCalled()
  expect(r).toEqual({ data: {}, error: null, loading: false })
})

it('propaga el error sin saldos parciales', async () => {
  vi.mocked(getTransactions).mockResolvedValue({ data: null, error: 'sin red', loading: false })
  const r = await getPocketBalances([pocket('a', '2026-10-01')], '2026-11-02')
  expect(r).toEqual({ data: null, error: 'sin red', loading: false })
})
