import { describe, it, expect, vi } from 'vitest'

vi.mock('@cofinance/core', async orig => ({
  ...(await orig<typeof import('@cofinance/core')>()),
  getTransactions: vi.fn(),
  getCategories: vi.fn()
}))

import { getTransactions, getCategories } from '@cofinance/core'
import { loadPeriodTransactions, loadCategories } from './loaders'

describe('loaders', () => {
  it('loadPeriodTransactions usa el rango del periodo', async () => {
    vi.mocked(getTransactions).mockResolvedValue({ data: [], error: null, loading: false })
    await loadPeriodTransactions('2026-11')
    expect(getTransactions).toHaveBeenCalledWith({ dateFrom: '2026-11-24', dateTo: '2026-12-23' })
  })
  it('lanza con el mensaje del service cuando hay error', async () => {
    vi.mocked(getCategories).mockResolvedValue({ data: null, error: 'boom', loading: false })
    await expect(loadCategories()).rejects.toThrow('boom')
  })
})
