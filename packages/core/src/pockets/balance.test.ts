import { describe, it, expect } from 'vitest'
import type { Category, Transaction } from '../types'
import { computePocketBalance, isPocketConfigured, selectablePockets } from './balance'

const pocket: Category = { id: 'p', userId: 'u', name: 'Emergencias', budget: 0, createdAt: 0, isSaving: true, openingBalance: 1000, trackingStartDate: '2026-10-01' }
const tx = (o: Partial<Transaction>): Transaction => ({ id: 'x', userId: 'u', username: 'u', categoryId: 'p', categoryName: '', amount: 0, description: '', date: '2026-10-15', month: '2026-10', type: 'expense', createdAt: 0, ...o })
const TODAY = '2026-11-02'

describe('saldo del bolsillo', () => {
  it('suma aportes y resta gastos pagados desde el bolsillo', () => {
    const deposit = tx({ amount: 500 })
    const withdrawal = tx({ amount: 300, categoryId: 'car', paymentMethod: 'debit_card', sourcePocketId: 'p' })
    expect(computePocketBalance(pocket, [deposit, withdrawal], TODAY)).toBe(1200)
  })

  it('omite fuera de rango, ingresos y abonos', () => {
    const txs = [
      tx({ amount: 10, date: '2026-09-30' }),
      tx({ amount: 10, date: '2026-11-03' }),
      tx({ amount: 10, type: 'income' }),
      tx({ amount: 10, type: 'card_payment' }),
    ]
    expect(computePocketBalance(pocket, txs, TODAY)).toBe(1000)
  })

  it('cuenta una fecha ISO de hoy', () => {
    expect(computePocketBalance(pocket, [tx({ amount: 50, date: '2026-11-02T05:00:00.000Z' })], TODAY)).toBe(1050)
  })

  it('cuenta un gasto de hoy en la noche (ISO UTC del día siguiente)', () => {
    const evening = new Date(2026, 10, 2, 20, 30).toISOString()
    expect(computePocketBalance(pocket, [tx({ amount: 50, date: evening })], TODAY)).toBe(1050)
  })

  it('un gasto con origen hacia otra categoría de ahorro no resta del bolsillo', () => {
    const other: Category = { ...pocket, id: 'trip', name: 'Viaje' }
    const transfer = tx({ amount: 200, categoryId: 'trip', paymentMethod: 'debit_card', sourcePocketId: 'p' })
    expect(computePocketBalance(pocket, [transfer], TODAY, [pocket, other])).toBe(1000)
  })

  it('puede quedar negativo', () => {
    const withdrawal = tx({ amount: 5000, categoryId: 'car', paymentMethod: 'debit_card', sourcePocketId: 'p' })
    expect(computePocketBalance(pocket, [withdrawal], TODAY)).toBe(-4000)
  })

  it('no supone saldo sin configuración', () => {
    expect(computePocketBalance({ ...pocket, openingBalance: undefined }, [], TODAY)).toBeNull()
    expect(computePocketBalance({ ...pocket, isSaving: false }, [], TODAY)).toBeNull()
    expect(isPocketConfigured({ ...pocket, trackingStartDate: '2026-02-30' })).toBe(false)
  })

  it('cuenta egresos legados sin tipo como aporte', () => {
    expect(computePocketBalance(pocket, [tx({ amount: 20, type: undefined })], TODAY)).toBe(1020)
  })

  it('un aporte con origen en el mismo bolsillo suma una sola vez', () => {
    expect(computePocketBalance(pocket, [tx({ amount: 100, sourcePocketId: 'p' })], TODAY)).toBe(1100)
  })
})

describe('bolsillos elegibles', () => {
  it('solo activos, de ahorro y configurados, por nombre', () => {
    const cats: Category[] = [
      { ...pocket, id: 'z', name: 'Viaje' },
      { ...pocket, id: 'a', name: 'Ahorro' },
      { ...pocket, id: 'arch', name: 'Archivado', archivedAt: 1 },
      { ...pocket, id: 'food', name: 'Comida', isSaving: false },
      { ...pocket, id: 'raw', name: 'Sin config', openingBalance: undefined },
    ]
    expect(selectablePockets(cats).map(c => c.id)).toEqual(['a', 'z'])
  })
})
