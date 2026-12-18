import { beforeEach, describe, it, expect, vi } from 'vitest'
import { setDoc, deleteDoc, addDoc, getDocs, where } from 'firebase/firestore'
import { createTransaction } from './transactions.service'
import { getRecurringExpenses, updateRecurringExpense } from './recurring-expenses.service'
import {
  createPendingTransactions,
  getPendingTransactions,
  getMerchantCategories,
  confirmPendingTransaction
} from './pending-transactions.service'

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` })),
  collection: vi.fn((_db: unknown, col: string) => ({ path: col })),
  query: vi.fn((ref: unknown) => ref),
  where: vi.fn(),
  setDoc: vi.fn(),
  addDoc: vi.fn(),
  getDocs: vi.fn(),
  deleteDoc: vi.fn()
}))
vi.mock('./firebase', () => ({
  useFirestoreDb: () => ({}),
  COLLECTIONS: {
    PENDING_TRANSACTIONS: 'pending_transactions',
    MERCHANT_CATEGORIES: 'merchant_categories'
  }
}))
vi.mock('./transactions.service', () => ({ createTransaction: vi.fn() }))
vi.mock('./recurring-expenses.service', () => ({ getRecurringExpenses: vi.fn(), updateRecurringExpense: vi.fn() }))

const ok = <T>(data: T) => ({ data, error: null, loading: false })
const pending = (o: Record<string, unknown> = {}) => ({
  id: 'p1', source: 'notification', rawText: 'x', amount: 12000, description: 'Gopass',
  date: '2026-11-22', merchantKey: 'gopass', capturedAt: 1, ...o
}) as any
const input = (o: Record<string, unknown> = {}) => ({
  type: 'expense', amount: 12400, description: 'Gopass', date: '2026-11-22',
  categoryId: 'k2', categoryName: 'Transporte', ...o
}) as any

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(createTransaction).mockResolvedValue(ok('t1'))
  vi.mocked(updateRecurringExpense).mockResolvedValue(ok(true))
  vi.mocked(getRecurringExpenses).mockResolvedValue(ok([{ id: 'r1', name: 'Gopass' }]) as any)
})

describe('createPendingTransactions', () => {
  it('usa el id de la captura', async () => {
    const items = [pending({ id: 'a' }), pending({ id: 'b' })]
    const r = await createPendingTransactions(items)
    await createPendingTransactions(items)
    expect(r.data).toEqual(['a', 'b'])
    expect(setDoc).toHaveBeenCalledWith({ path: 'pending_transactions/a' }, items[0])
    expect(setDoc).toHaveBeenCalledWith({ path: 'pending_transactions/b' }, items[1])
    expect(setDoc).toHaveBeenCalledTimes(4)
    expect(addDoc).not.toHaveBeenCalled()
  })
})

describe('getPendingTransactions', () => {
  it('ordena por date desc y capturedAt desc', async () => {
    const mk = (id: string, date: string, capturedAt: number) => ({ id, data: () => ({ date, capturedAt }) })
    vi.mocked(getDocs).mockResolvedValue({ docs: [mk('a', '2026-11-20', 5), mk('b', '2026-11-22', 1), mk('c', '2026-11-22', 9)] } as any)
    const r = await getPendingTransactions('u1')
    expect(r.data!.map(p => p.id)).toEqual(['c', 'b', 'a'])
  })
  it('filtra por capturedBy', async () => {
    vi.mocked(getDocs).mockResolvedValue({ docs: [] } as any)
    await getPendingTransactions('u1')
    expect(where).toHaveBeenCalledWith('capturedBy', '==', 'u1')
  })
})

describe('getMerchantCategories', () => {
  it('devuelve un record por id', async () => {
    vi.mocked(getDocs).mockResolvedValue({ docs: [{ id: 'gopass', data: () => ({ categoryId: 'k2' }) }] } as any)
    const r = await getMerchantCategories()
    expect(r.data).toEqual({ gopass: { categoryId: 'k2' } })
  })
})

describe('confirmPendingTransaction', () => {
  it('crea la transacción con month derivado', async () => {
    const r = await confirmPendingTransaction(pending(), input())
    expect(r.data).toBe('t1')
    expect(createTransaction).toHaveBeenCalledWith({ ...input(), month: '2026-11' })
  })
  it('recuerda la categoría del comercio', async () => {
    await confirmPendingTransaction(pending(), input())
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'merchant_categories/gopass' },
      { categoryId: 'k2', categoryName: 'Transporte', updatedAt: expect.any(Number) }
    )
  })
  it('marca el recurrente', async () => {
    await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(updateRecurringExpense).toHaveBeenCalledWith('r1', {
      lastPaidAt: new Date(2026, 10, 22).getTime(), lastPaidAmount: 12400, lastPaidManual: false
    })
  })
  it('reemplaza la marca manual del mismo periodo con el pago real', async () => {
    vi.mocked(getRecurringExpenses).mockResolvedValue(
      ok([{ id: 'r1', name: 'Gopass', lastPaidAt: new Date(2026, 10, 22, 18).getTime(), lastPaidAmount: 9000, lastPaidManual: true }]) as any)
    await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(updateRecurringExpense).toHaveBeenCalledWith('r1', {
      lastPaidAt: new Date(2026, 10, 22).getTime(), lastPaidAmount: 12400, lastPaidManual: false
    })
  })
  it('no pisa una marca manual de un periodo posterior', async () => {
    vi.mocked(getRecurringExpenses).mockResolvedValue(
      ok([{ id: 'r1', name: 'Gopass', lastPaidAt: new Date(2026, 10, 25).getTime(), lastPaidManual: true }]) as any)
    await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(updateRecurringExpense).not.toHaveBeenCalled()
  })
  it('no pisa un pago más reciente del recurrente', async () => {
    vi.mocked(getRecurringExpenses).mockResolvedValue(
      ok([{ id: 'r1', name: 'Gopass', lastPaidAt: new Date(2026, 10, 25).getTime() }]) as any)
    await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(updateRecurringExpense).not.toHaveBeenCalled()
  })
  it('actualiza si el pago previo del recurrente es más viejo', async () => {
    vi.mocked(getRecurringExpenses).mockResolvedValue(
      ok([{ id: 'r1', name: 'Gopass', lastPaidAt: new Date(2026, 9, 22).getTime() }]) as any)
    await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(updateRecurringExpense).toHaveBeenCalled()
  })
  it('si no se pueden leer los recurrentes, no marca y no falla', async () => {
    vi.mocked(getRecurringExpenses).mockResolvedValue({ data: null, error: 'net', loading: false })
    const r = await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(r.data).toBe('t1')
    expect(updateRecurringExpense).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalled()
  })
  it('reintenta una vez el borrado del pendiente', async () => {
    vi.mocked(deleteDoc).mockRejectedValueOnce(new Error('x'))
    const r = await confirmPendingTransaction(pending(), input())
    expect(r.data).toBe('t1')
    expect(deleteDoc).toHaveBeenCalledTimes(2)
  })
  it('si el reintento también falla, igual devuelve el id', async () => {
    vi.mocked(deleteDoc).mockRejectedValue(new Error('x'))
    const r = await confirmPendingTransaction(pending(), input())
    expect(r.data).toBe('t1')
    expect(r.error).toBeNull()
    expect(deleteDoc).toHaveBeenCalledTimes(2)
    expect(console.error).toHaveBeenCalled()
  })
  it('borra el pendiente al final', async () => {
    await confirmPendingTransaction(pending(), input())
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'pending_transactions/p1' })
  })
  it('si createTransaction falla, no toca nada más', async () => {
    vi.mocked(createTransaction).mockResolvedValue({ data: null, error: 'boom', loading: false })
    const r = await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(r.error).toBe('boom')
    expect(getRecurringExpenses).not.toHaveBeenCalled()
    expect(deleteDoc).not.toHaveBeenCalled()
    expect(updateRecurringExpense).not.toHaveBeenCalled()
    expect(setDoc).not.toHaveBeenCalled()
  })
  it('si falla la memoria o el recurrente, igual devuelve el id y borra', async () => {
    vi.mocked(setDoc).mockRejectedValue(new Error('mem'))
    vi.mocked(updateRecurringExpense).mockResolvedValue({ data: null, error: 'rec', loading: false })
    const r = await confirmPendingTransaction(pending({ recurringExpenseId: 'r1' }), input())
    expect(r.data).toBe('t1')
    expect(r.error).toBeNull()
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'pending_transactions/p1' })
    expect(console.error).toHaveBeenCalled()
  })
})
