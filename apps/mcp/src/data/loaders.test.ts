import { describe, it, expect, vi } from 'vitest'

vi.mock('@cofinance/core', async orig => ({
  ...(await orig<typeof import('@cofinance/core')>()),
  getTransactions: vi.fn(),
  getCategories: vi.fn()
}))

import { getTransactions, getCategories } from '@cofinance/core'
import { loadPeriodTransactions, loadTransactionsRange, loadCategories } from './loaders'

describe('loaders', () => {
  it('loadPeriodTransactions usa el rango del periodo', async () => {
    vi.mocked(getTransactions).mockResolvedValue({ data: [], error: null, loading: false })
    await loadPeriodTransactions('2026-11')
    expect(getTransactions).toHaveBeenCalledWith({ dateFrom: '2026-11-24', dateTo: '2026-12-23' })
  })
  it('loadTransactionsRange consulta el rango dado', async () => {
    vi.mocked(getTransactions).mockResolvedValue({ data: [], error: null, loading: false })
    await loadTransactionsRange('2026-10-01', '2026-10-15')
    expect(getTransactions).toHaveBeenCalledWith({ dateFrom: '2026-10-01', dateTo: '2026-10-15' })
  })
  it('lanza con el mensaje del service cuando hay error', async () => {
    vi.mocked(getCategories).mockResolvedValue({ data: null, error: 'boom', loading: false })
    await expect(loadCategories()).rejects.toThrow('boom')
  })
})
