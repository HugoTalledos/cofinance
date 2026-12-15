import { describe, it, expect, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import { registerTools, type ToolDeps } from './register'
import type { PeriodInfo } from '../analysis/types'

// Fixtures propios: remaining 2.500.000, bolsillos 2.300.000, pendiente 1.200.000 → neto 3.600.000
const cat = (o: Partial<Category> & { id: string; name: string }): Category =>
  ({ userId: 'u', budget: 0, createdAt: 0, ...o })
const categories: Category[] = [
  cat({ id: 'mercado', name: 'Mercado', budget: 1_500_000 }),
  cat({ id: 'ahorro', name: 'Ahorro', isSaving: true, openingBalance: 0, trackingStartDate: '2026-01-01' }),
  cat({ id: 'viejo', name: 'Viejo', isSaving: true, openingBalance: 0, trackingStartDate: '2026-01-01', archivedAt: 1 })
]
const tx = (o: Partial<Transaction>): Transaction =>
  ({ id: 't', userId: 'u', username: 'u', categoryId: '', categoryName: '', amount: 0, description: '', date: '2026-12-01', month: '2026-12', createdAt: 0, ...o })
const txs: Transaction[] = [
  tx({ id: 'i', type: 'income', amount: 4_000_000 }),
  tx({ id: 'm', categoryId: 'mercado', categoryName: 'Mercado', amount: 1_000_000 }),
  tx({ id: 'a', categoryId: 'ahorro', categoryName: 'Ahorro', amount: 500_000 })
]
const recurring: RecurringExpense[] = [
  { id: 'r', userId: 'u', name: 'Arriendo', fixedAmount: 1_200_000, categoryId: 'mercado', categoryName: 'Mercado', createdAt: 0 }
]
const balances = { ahorro: 2_000_000, viejo: 300_000 }

const info = (key: string): PeriodInfo => ({ key, label: `P ${key}`, startDate: `${key}-24`, endDate: `${key}-28` })

const fakeDeps = (over: Partial<ToolDeps> = {}): ToolDeps => ({
  today: () => '2026-12-14',
  currentPeriodKey: () => '2026-11',
  recentPeriodKeys: (count: number) => ['2026-11', '2026-10', '2026-09', '2026-08'].slice(0, count),
  periodInfo: info,
  loadPeriodTransactions: vi.fn(async () => txs),
  loadTransactionsRange: vi.fn(async () => txs),
  loadCategories: vi.fn(async () => categories),
  loadRecurring: vi.fn(async () => recurring),
  loadPocketBalances: vi.fn(async () => balances),
  loadCardStatuses: vi.fn(async () => []),
  ...over
})

const connect = async (deps: ToolDeps) => {
  const server = new McpServer({ name: 'test', version: '0.0.0' })
  registerTools(server, deps)
  const [clientT, serverT] = InMemoryTransport.createLinkedPair()
  await server.connect(serverT)
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  await client.connect(clientT)
  return client
}

const call = async (deps: ToolDeps, name: string, args: Record<string, unknown> = {}) =>
  (await connect(deps)).callTool({ name, arguments: args })

describe('registerTools', () => {
  it('expone exactamente las 7 tools de lectura', async () => {
    const { tools } = await (await connect(fakeDeps())).listTools()
    expect(tools.map(t => t.name).sort()).toEqual([
      'get_liquidity_snapshot', 'get_period_summary', 'get_spending_trends', 'list_cards_and_pockets',
      'list_categories', 'list_recurring_expenses', 'list_transactions'
    ])
    expect(tools.every(t => t.annotations?.readOnlyHint === true)).toBe(true)
    const liquidity = tools.find(t => t.name === 'get_liquidity_snapshot')!
    expect(liquidity.description).toMatch(/cupo/i)
  })

  it('get_liquidity_snapshot devuelve el neto', async () => {
    const res = await call(fakeDeps(), 'get_liquidity_snapshot')
    expect(res.isError).toBeFalsy()
    const s = res.structuredContent as { remaining: number; pocketsTotal: number; committed: number; net: number }
    expect(s.remaining).toBe(2_500_000)
    expect(s.pocketsTotal).toBe(2_300_000)
    expect(s.committed).toBe(1_200_000)
    expect(s.net).toBe(s.remaining + s.pocketsTotal - s.committed)
    expect(s.net).toBe(3_600_000)
    const text = (res.content as Array<{ type: string; text: string }>)[0]
    expect(JSON.parse(text.text)).toEqual(res.structuredContent)
  })

  it('get_liquidity_snapshot tolera falla de bolsillos', async () => {
    const deps = fakeDeps({ loadPocketBalances: vi.fn(async () => { throw new Error('boom') }) })
    const res = await call(deps, 'get_liquidity_snapshot')
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as { unavailable: string[] }).unavailable).toContain('pockets')
  })

  it('get_liquidity_snapshot tolera falla de tarjetas', async () => {
    const deps = fakeDeps({ loadCardStatuses: vi.fn(async () => { throw new Error('boom') }) })
    const res = await call(deps, 'get_liquidity_snapshot')
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as { unavailable: string[] }).unavailable).toContain('cards')
  })

  it('list_transactions rechaza limit 501', async () => {
    const res = await call(fakeDeps(), 'list_transactions', { limit: 501 })
    expect(res.isError).toBe(true)
    expect((res.content as Array<{ text: string }>)[0].text).toMatch(/validation/i)
  })

  it('list_transactions sin periodo ni fechas usa el periodo actual', async () => {
    const deps = fakeDeps()
    const res = await call(deps, 'list_transactions', { limit: 2 })
    expect(deps.loadPeriodTransactions).toHaveBeenCalledWith('2026-11')
    expect(res.structuredContent).toMatchObject({ total: 3, truncated: true })
  })

  it('list_transactions con fechas completa el extremo faltante con el periodo actual', async () => {
    const deps = fakeDeps()
    await call(deps, 'list_transactions', { dateFrom: '2026-10-01' })
    expect(deps.loadTransactionsRange).toHaveBeenCalledWith('2026-10-01', '2026-11-28')
    expect(deps.loadPeriodTransactions).not.toHaveBeenCalled()
  })

  it('list_transactions rechaza dateFrom posterior a dateTo', async () => {
    const deps = fakeDeps()
    const res = await call(deps, 'list_transactions', { dateFrom: '2026-11-20', dateTo: '2026-11-01' })
    expect(res.isError).toBe(true)
    expect((res.content as Array<{ text: string }>)[0].text).toContain('dateFrom no puede ser posterior a dateTo')
    expect(deps.loadTransactionsRange).not.toHaveBeenCalled()
  })

  it('periodKey rechaza meses fuera de 01-12', async () => {
    for (const periodKey of ['2026-00', '2026-13']) {
      const res = await call(fakeDeps(), 'get_period_summary', { periodKey })
      expect(res.isError).toBe(true)
      expect((res.content as Array<{ text: string }>)[0].text).toMatch(/validation/i)
    }
  })

  it('list_transactions con periodKey lee ese periodo', async () => {
    const deps = fakeDeps()
    await call(deps, 'list_transactions', { periodKey: '2026-09', type: 'expense' })
    expect(deps.loadPeriodTransactions).toHaveBeenCalledWith('2026-09')
  })

  it('get_spending_trends usa periodos cerrados en orden cronológico', async () => {
    const deps = fakeDeps()
    const res = await call(deps, 'get_spending_trends', { periods: 2 })
    const keys = (res.structuredContent as { periods: Array<{ period: PeriodInfo }> }).periods.map(p => p.period.key)
    expect(keys).toEqual(['2026-09', '2026-10'])
    expect(deps.loadPeriodTransactions).not.toHaveBeenCalledWith('2026-11')
  })

  it('get_period_summary usa el periodo pedido', async () => {
    const res = await call(fakeDeps(), 'get_period_summary', { periodKey: '2026-10' })
    expect(res.structuredContent).toMatchObject({ period: { key: '2026-10' }, income: 4_000_000, remaining: 2_500_000 })
  })

  it('list_cards_and_pockets devuelve tarjetas y bolsillos', async () => {
    const res = await call(fakeDeps(), 'list_cards_and_pockets')
    const out = res.structuredContent as { cards: unknown[]; pockets: Array<{ id: string; balance: number | null }> }
    expect(out.cards).toEqual([])
    expect(out.pockets.map(p => [p.id, p.balance])).toEqual([['ahorro', 2_000_000], ['viejo', 300_000]])
  })

  it('una falla de lectura devuelve isError', async () => {
    const deps = fakeDeps({ loadCategories: vi.fn(async () => { throw new Error('sin permiso') }) })
    const res = await call(deps, 'list_categories')
    expect(res.isError).toBe(true)
    expect((res.content as Array<{ text: string }>)[0].text).toBe('No se pudo leer las categorías: sin permiso')
  })
})
