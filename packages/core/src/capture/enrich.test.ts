import { describe, expect, it } from 'vitest'
import type { CreditCard, RecurringExpense } from '../types'
import { buildPendingTransaction, normalizeMerchant, type EnrichContext } from './enrich'

const t = new Date(2026, 10, 22, 23, 30).getTime()
const n = (packageName: string, title: string, text: string) =>
  ({ id: 'n1', packageName, title, text, postTime: t })
const nu = (desc = 'TIENDA D1 TUNJA CR 6') =>
  n('com.nu.production', 'Compra aprobada por $2.950,00',
    `Tu compra en ${desc} por $2.950,00 con tu tarjeta terminada en 8164 ha sido aprobada.`)
const empty: EnrichContext = { cards: [], recurring: [], merchantCategories: {} }
const nuCard = { id: 'c1', bank: 'NU Colombia' } as CreditCard
const gopass = { id: 'r1', name: 'Gopass', categoryId: 'k2', categoryName: 'Transporte' } as RecurringExpense
const bco = n('com.google.android.apps.messaging', '3009109898',
  'Bancoomeva informa compra recurrente con T.Credito Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3')

describe('normalizeMerchant', () => {
  it('quita número final y espacios', () => {
    expect(normalizeMerchant('TIENDA D1 TUNJA CR 6')).toBe('tienda d1 tunja cr')
    expect(normalizeMerchant('Tienda  D1 Tunja CR 10')).toBe('tienda d1 tunja cr')
  })
  it('quita tildes y / -> -', () => {
    expect(normalizeMerchant('Éxito / Calle 10')).toBe('exito - calle')
  })
})

describe('buildPendingTransaction', () => {
  it('asigna tarjeta y merchantKey', () => {
    const p = buildPendingTransaction(nu(), { ...empty, cards: [nuCard] })
    expect(p).toMatchObject({ creditCardId: 'c1', creditCardBank: 'NU Colombia', merchantKey: 'tienda d1 tunja cr' })
  })
  it('compra de RappiCard asigna la tarjeta Rappi', () => {
    const p = buildPendingTransaction(
      n('com.grability.rappi', 'RappiCard | Compra exitosa', 'Tu compra en ISHA MODA por $ 144.000 fue exitosa. Consulta los detalles de tu compra en tus transacciones.'),
      { ...empty, cards: [nuCard, { id: 'c3', bank: 'Rappi' } as CreditCard] })
    expect(p).toMatchObject({ creditCardId: 'c3', creditCardBank: 'Rappi', merchantKey: 'isha moda' })
  })
  it('sin tarjeta del banco', () => {
    const p = buildPendingTransaction(nu(), { ...empty, cards: [{ id: 'x', bank: 'Bancolombia' } as CreditCard] })
    expect(p.creditCardId).toBeUndefined()
  })
  it('débito sin tarjeta ni merchantKey', () => {
    const p = buildPendingTransaction(
      n('com.nequi.MobileApp', 'Envío de plata exitoso', 'Te contamos que el envío de plata por $1.000 fue exitoso. Puedes revisar en tus movimientos'),
      { ...empty, cards: [nuCard] })
    expect(p.creditCardId).toBeUndefined()
    expect(p.merchantKey).toBeUndefined()
  })
  it('memoria de comercio sugiere categoría', () => {
    const ctx = { ...empty, merchantCategories: { 'tienda d1 tunja cr': { categoryId: 'k1', categoryName: 'Mercado', updatedAt: 1 } } }
    const p = buildPendingTransaction(nu('TIENDA D1 TUNJA CR 10'), ctx)
    expect(p).toMatchObject({ suggestedCategoryId: 'k1', suggestedCategoryName: 'Mercado' })
  })
  it('recurrente Bancoomeva GOPASS', () => {
    const p = buildPendingTransaction(bco, { ...empty, cards: [{ id: 'c2', bank: 'Bancoomeva' } as CreditCard], recurring: [gopass] })
    expect(p).toMatchObject({ recurringExpenseId: 'r1', recurringExpenseName: 'Gopass', suggestedCategoryId: 'k2', creditCardId: 'c2' })
  })
  it('la memoria gana sobre el recurrente', () => {
    const ctx = { ...empty, recurring: [gopass], merchantCategories: { gopass: { categoryId: 'k1', categoryName: 'Mercado', updatedAt: 1 } } }
    const p = buildPendingTransaction(bco, ctx)
    expect(p.suggestedCategoryId).toBe('k1')
    expect(p.recurringExpenseId).toBe('r1')
  })
  it('ignora recurrentes con nombre vacío', () => {
    const p = buildPendingTransaction(bco, { ...empty, recurring: [{ ...gopass, name: '  ' }] })
    expect(p.recurringExpenseId).toBeUndefined()
  })
  it('respaldo genérico: sin merchantKey ni sugerencias', () => {
    const ctx = { ...empty, recurring: [gopass], merchantCategories: { hola: { categoryId: 'k1', categoryName: 'Mercado', updatedAt: 1 } } }
    const p = buildPendingTransaction(n('com.nu.production', 'Hola', 'Algo raro de $5.000 en Gopass'), ctx)
    expect(p.amount).toBe(5000)
    expect(p.merchantKey).toBeUndefined()
    expect(p.suggestedCategoryId).toBeUndefined()
    expect(p.recurringExpenseId).toBeUndefined()
  })
  it('ignora recurrentes con nombre normalizado de menos de 4 letras', () => {
    const p = buildPendingTransaction(bco, { ...empty, recurring: [{ ...gopass, name: 'GO' }] })
    expect(p.recurringExpenseId).toBeUndefined()
  })
  it('asigna capturedBy', () => {
    expect(buildPendingTransaction(nu(), empty, 'u1').capturedBy).toBe('u1')
  })
  it('id, rawText, capturedAt y sin undefined', () => {
    const p = buildPendingTransaction(nu(), empty, 'u1')
    expect(p.id).toBe('n1')
    expect(p.rawText).toBe('Compra aprobada por $2.950,00\nTu compra en TIENDA D1 TUNJA CR 6 por $2.950,00 con tu tarjeta terminada en 8164 ha sido aprobada.')
    expect(p.capturedAt).toBe(t)
    expect(Object.values(p)).not.toContain(undefined)
  })
})
