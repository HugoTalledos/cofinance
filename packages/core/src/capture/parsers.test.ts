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
  it('rappicard compra', () => {
    expect(parseCapture(n('com.grability.rappi', 'RappiCard | Compra exitosa',
      'Tu compra en ISHA MODA por $ 144.000 fue exitosa. Consulta los detalles de tu compra en tus transacciones.')))
      .toEqual({ source: 'rappi', kind: 'purchase', amount: 144000, description: 'ISHA MODA', date: '2026-11-22', paymentMethod: 'credit_card', matched: true })
  })
  it('bancoomeva usa fecha del texto', () => {
    expect(parseCapture(n(sms, '3009109898', bcoText('T.Credito'), new Date(2026, 10, 25).getTime())))
      .toEqual({ source: 'bancoomeva', kind: 'purchase', amount: 12400, description: 'GOPASS', date: '2026-11-22', paymentMethod: 'credit_card', matched: true })
  })
  it('bancoomeva que menciona a Bancolombia sigue siendo bancoomeva', () => {
    expect(parseCapture(n(sms, '3009109898', 'Bancoomeva informa compra con T.Debito Visa *4219 el 2026/11/22 a las 21:15:31 en BANCOLOMBIA PSE por $12,400.00. Mas info 3009109898 opc * 3')))
      .toMatchObject({ source: 'bancoomeva', amount: 12400, description: 'BANCOLOMBIA PSE', matched: true })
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

  describe('bancolombia', () => {
    const bco = (text: string) => parseCapture(n(sms, '85540', text))
    const base = { source: 'bancolombia', paymentMethod: 'debit_card', matched: true }

    it('compra con T.Deb', () => {
      expect(bco('Bancolombia: Compraste $2.655.371,00 en RAPPIPAY con tu T.Deb *3113, el 02/11/2026 a las 09:32. Si tienes dudas, encuentranos aqui: 6045109095 o 018000931987. Estamos cerca.'))
        .toEqual({ ...base, kind: 'purchase', amount: 2655371, description: 'RAPPIPAY', date: '2026-11-02' })
    })
    it('compra formato viejo toma la fecha y no la hora', () => {
      expect(bco('Bancolombia le informa Compra por $21.930,00 en TIENDA D1 SOGAMOSO U 17:21. 30/06/2024 T.Deb *0963. Inquietudes al 6045109095/018000931987.'))
        .toEqual({ ...base, kind: 'purchase', amount: 21930, description: 'TIENDA D1 SOGAMOSO U', date: '2024-06-30' })
    })
    it('pagaste a un destino', () => {
      expect(bco('Bancolombia: Pagaste $93,500.00 a AKUA COLOMBIA ACQUIRING S A desde tu producto 5284 el 05/12/2026 12:47:18. ¿Dudas? Llamanos al 6045109095. Estamos cerca'))
        .toEqual({ ...base, kind: 'purchase', amount: 93500, description: 'AKUA COLOMBIA ACQUIRING S A', date: '2026-12-05' })
    })
    it('transferencia con año de 2 dígitos', () => {
      expect(bco('Bancolombia: Transferiste $7,900.00 desde tu cuenta *5284 a la cuenta *3103309994 el 16/12/26 a las 12:31. ¿Dudas? Llamanos al 018000931987. Estamos cerca.'))
        .toEqual({ ...base, kind: 'transfer', amount: 7900, description: 'Transferencia a cuenta *9994', date: '2026-12-16' })
    })
    it('transferencia a una llave Bre-b', () => {
      expect(bco('Bancolombia: NOMBRE, transferiste $165,000.00 a la llave @llave123 desde tu cuenta *5284 a JUAN PEREZ el 10/11/26 a las 11:46. Con Bre-b es de una y gratis. Dudas al 018000912345.'))
        .toEqual({ ...base, kind: 'transfer', amount: 165000, description: 'Transferencia a JUAN PEREZ', date: '2026-11-10' })
    })
    it('pago con código QR', () => {
      expect(bco('Bancolombia: NOMBRE APELLIDO pagaste $19,000.00 por codigo QR desde tu cuenta *5284 a la llave 0029595113 el 09/12/2026 a las 16:22. Con codigo QR es facil y de una. Dudas al 018000912345.'))
        .toEqual({ ...base, kind: 'transfer', amount: 19000, description: 'Pago QR', date: '2026-12-09' })
    })
    it('transferencia con QR', () => {
      expect(bco('Realizaste una transferencia con QR por $15.000,00 desde cta 5284 a cta 2212. 10/05/2025 14:03. Dudas al 018000931987. Bancolombia'))
        .toEqual({ ...base, kind: 'transfer', amount: 15000, description: 'Pago QR', date: '2025-05-10' })
    })
    it('retiro', () => {
      expect(bco('Bancolombia: Retiraste $20,000 en nuestro corresponsal BARRIO LAS QUINTAS TUNJA 6 en TUNJA, el 24/11/26 a las 16:35. Si tienes dudas, hablemos: 018000931987. A tu lado siempre.'))
        .toEqual({ ...base, kind: 'transfer', amount: 20000, description: 'Retiro en nuestro corresponsal BARRIO LAS QUINTAS TUNJA 6 en TUNJA', date: '2026-11-24' })
    })
    it('retiro en cajero', () => {
      expect(bco('Bancolombia: Retiraste $200.000,00 en EXITOSOGAM1 de tu T.Deb **0963 el 31/01/2026 a las 17:58. Si tienes dudas, llamanos al 6045109095. Estamos cerca'))
        .toEqual({ ...base, kind: 'transfer', amount: 200000, description: 'Retiro en EXITOSOGAM1', date: '2026-01-31' })
    })
    it('transferencia por QR con fecha AAAA/MM/DD', () => {
      expect(bco('Bancolombia: Transferiste $12.000,00 por QR desde tu cuenta 5284 a la cuenta 5059, el 2026/01/07 10:15. Dudas al 018000931987.'))
        .toEqual({ ...base, kind: 'transfer', amount: 12000, description: 'Pago QR', date: '2026-01-07' })
    })
    it('un pago de Bancolombia a Bancoomeva es de Bancolombia', () => {
      expect(bco('Bancolombia: Pagaste $500,000.00 a Bancoomeva desde tu producto *5284 el 01/12/2025 11:11:20. ¿Dudas? Llamanos al 6045109095. Estamos cerca'))
        .toEqual({ ...base, kind: 'purchase', amount: 500000, description: 'Bancoomeva', date: '2025-12-01' })
    })
    it('formato desconocido de Bancolombia cae al respaldo', () => {
      expect(bco('Bancolombia: Algo nuevo por $5.000')).toMatchObject({ source: 'bancolombia', amount: 5000, matched: false })
    })
  })
})
