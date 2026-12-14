import { describe, expect, it } from 'vitest'
import { parseCapture } from './parsers'

const t = new Date(2026, 10, 22, 23, 30).getTime()
const n = (packageName: string, title: string, text: string, postTime = t) =>
  ({ id: '1', packageName, title, text, postTime })

const bcoText = (card: string) =>
  `Bancoomeva informa compra recurrente con ${card} Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3`
const sms = 'com.google.android.apps.messaging'

describe('parseCapture', () => {
  it('nu compra', () => {
    expect(parseCapture(n('com.nu.production', 'Compra aprobada por $2.950,00',
      'Tu compra en TIENDA D1 TUNJA CR 6 por $2.950,00 con tu tarjeta terminada en 8164 ha sido aprobada.')))
      .toEqual({ source: 'nu', kind: 'purchase', amount: 2950, description: 'TIENDA D1 TUNJA CR 6', date: '2026-11-22', paymentMethod: 'credit_card', matched: true })
  })
  it('nu envío', () => {
    expect(parseCapture(n('com.nu.production', 'Enviaste $7.000,00',
      'Le enviaste a ANA** YIB*** VEG*** BUS***** en su cuenta de Daviplata.')))
      .toMatchObject({ source: 'nu', kind: 'transfer', amount: 7000, description: 'ANA** YIB*** VEG*** BUS***** (Daviplata)', paymentMethod: 'debit_card', matched: true })
  })
  it('nequi', () => {
    expect(parseCapture(n('com.nequi.MobileApp', 'Envío de plata exitoso',
      'Te contamos que el envío de plata por $1.000 fue exitoso. Puedes revisar en tus movimientos')))
      .toMatchObject({ source: 'nequi', kind: 'transfer', amount: 1000, description: 'Envío de plata', paymentMethod: 'debit_card', matched: true })
  })
  it('bancoomeva usa fecha del texto', () => {
    expect(parseCapture(n(sms, '3009109898', bcoText('T.Credito'), new Date(2026, 10, 25).getTime())))
      .toEqual({ source: 'bancoomeva', kind: 'purchase', amount: 12400, description: 'GOPASS', date: '2026-11-22', paymentMethod: 'credit_card', matched: true })
  })
  it('bancoomeva débito', () => {
    expect(parseCapture(n(sms, '3009109898', bcoText('T.Debito'))).paymentMethod).toBe('debit_card')
  })
  it('fecha local de postTime a las 23:30', () => {
    expect(parseCapture(n('com.nu.production', 'Hola', 'Algo')).date).toBe('2026-11-22')
  })
  it('sms sin Bancoomeva es unknown', () => {
    expect(parseCapture(n(sms, 'X', 'Pago por $3.000')).source).toBe('unknown')
  })
  it('texto irreconocible con monto', () => {
    expect(parseCapture(n('com.nu.production', 'Hola', 'Algo raro de $5.000')))
      .toEqual({ source: 'nu', kind: 'purchase', amount: 5000, description: 'Hola', date: '2026-11-22', matched: false })
  })
  it('texto irreconocible sin monto', () => {
    expect(parseCapture(n('com.nu.production', 'Hola', 'Nada')).amount).toBeNull()
    const long = 'x'.repeat(80)
    const r = parseCapture(n('com.nu.production', '', long))
    expect(r.description).toBe('x'.repeat(60))
    expect(r.amount).toBeNull()
  })
})
