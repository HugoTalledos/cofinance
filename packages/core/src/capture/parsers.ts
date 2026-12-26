import { formatDateToString } from '../types'
import type { PaymentMethod } from '../types'
import { parseAmount } from './amount'
import type { CapturedNotification, CaptureSource, ParsedPayment } from './types'

export const CAPTURE_SOURCES: Record<string, Exclude<CaptureSource, 'unknown'> | 'sms'> = {
  'com.nu.production': 'nu',
  'com.nequi.MobileApp': 'nequi',
  'com.grability.rappi': 'rappi',
  'com.google.android.apps.messaging': 'sms',
  'com.samsung.android.messaging': 'sms',
}

const NU_PURCHASE = /Tu compra en (.+?) por (\$[\d.,]+)/i
const NU_TRANSFER = /Le enviaste a (.+?) en su cuenta de (.+?)\./i
const NEQUI_TRANSFER = /env[ií]o de plata por (\$[\d.,]+)/i
const RAPPI_PURCHASE = /Tu compra en (.+?) por (\$\s?[\d.,]+) fue exitosa/i
const BANCOOMEVA = /con T\.?\s?(Cr[eé]dito|D[eé]bito).*? el (\d{4})\/(\d{2})\/(\d{2}).*? en (.+?) por (\$[\d.,]+)/i

// Bancolombia: fecha DD/MM/AA(AA). En cada patrón: monto, [detalle], día, mes, año.
const DMY = '(\\d{2})\\/(\\d{2})\\/(\\d{2,4})'
const BCOL_PURCHASE = new RegExp(`Compraste (\\$[\\d.,]+) en (.+?) con tu T\\.?\\s?Deb.*? el ${DMY}`, 'i')
const BCOL_PURCHASE_OLD = new RegExp(`Compra por (\\$[\\d.,]+) en (.+?) \\d{1,2}:\\d{2}\\.\\s*${DMY}`, 'i')
const BCOL_PAYMENT = new RegExp(`Pagaste (\\$[\\d.,]+) a (.+?) desde tu producto.*? el ${DMY}`, 'i')
const BCOL_QR_PAYMENT = new RegExp(`pagaste (\\$[\\d.,]+) por c[oó]digo QR.*? el ${DMY}`, 'i')
const BCOL_QR_TRANSFER = new RegExp(`transferencia con QR por (\\$[\\d.,]+).*?${DMY}`, 'i')
const BCOL_TRANSFER = new RegExp(`Transferiste (\\$[\\d.,]+) desde tu cuenta.*? a la cuenta \\*?(\\d+) el ${DMY}`, 'i')
const BCOL_KEY_TRANSFER = new RegExp(`transferiste (\\$[\\d.,]+) a la llave \\S+ desde tu cuenta \\S+ a (.+?) el ${DMY}`, 'i')
const BCOL_WITHDRAWAL = new RegExp(`Retiraste (\\$[\\d.,]+) en (.+?)(?:,| de tu T\\.?\\s?Deb \\S+) el ${DMY}`, 'i')
// Formato con fecha AAAA/MM/DD: monto, año, mes, día
const BCOL_QR_TRANSFER_YMD = /Transferiste (\$[\d.,]+) por QR.*? el (\d{4})\/(\d{2})\/(\d{2})/i

/** DD/MM/AA(AA) → YYYY-MM-DD */
const dmyToIso = (d: string, m: string, y: string) => `${y.length === 2 ? `20${y}` : y}-${m}-${d}`

function parseBancolombia(body: string): Omit<ParsedPayment, 'source' | 'paymentMethod' | 'matched'> | null {
  let m: RegExpMatchArray | null
  if ((m = body.match(BCOL_QR_TRANSFER_YMD))) {
    return { kind: 'transfer', amount: parseAmount(m[1]), description: 'Pago QR', date: `${m[2]}-${m[3]}-${m[4]}` }
  }
  if ((m = body.match(BCOL_QR_PAYMENT)) || (m = body.match(BCOL_QR_TRANSFER))) {
    return { kind: 'transfer', amount: parseAmount(m[1]), description: 'Pago QR', date: dmyToIso(m[2], m[3], m[4]) }
  }
  if ((m = body.match(BCOL_PURCHASE)) || (m = body.match(BCOL_PURCHASE_OLD)) || (m = body.match(BCOL_PAYMENT))) {
    return { kind: 'purchase', amount: parseAmount(m[1]), description: m[2].trim(), date: dmyToIso(m[3], m[4], m[5]) }
  }
  if ((m = body.match(BCOL_TRANSFER))) {
    return { kind: 'transfer', amount: parseAmount(m[1]), description: `Transferencia a cuenta *${m[2].slice(-4)}`, date: dmyToIso(m[3], m[4], m[5]) }
  }
  if ((m = body.match(BCOL_KEY_TRANSFER))) {
    return { kind: 'transfer', amount: parseAmount(m[1]), description: `Transferencia a ${m[2].trim()}`, date: dmyToIso(m[3], m[4], m[5]) }
  }
  if ((m = body.match(BCOL_WITHDRAWAL))) {
    return { kind: 'transfer', amount: parseAmount(m[1]), description: `Retiro en ${m[2].trim()}`, date: dmyToIso(m[3], m[4], m[5]) }
  }
  return null
}

/**
 * Banco de un SMS. Un texto que empieza por "Bancoomeva" es de Bancoomeva aunque
 * nombre a Bancolombia (p. ej. PSE); si no, manda Bancolombia, que puede nombrar a
 * Bancoomeva como destino de un pago. Debe coincidir con el filtro nativo.
 */
function smsBank(text: string): CaptureSource {
  const lower = text.trim().toLowerCase()
  if (lower.startsWith('bancoomeva')) return 'bancoomeva'
  if (/\bbancolombia\b/.test(lower)) return 'bancolombia'
  return lower.includes('bancoomeva') ? 'bancoomeva' : 'unknown'
}

export function parseCapture(n: CapturedNotification): ParsedPayment {
  const mapped = CAPTURE_SOURCES[n.packageName]
  const body = `${n.title}\n${n.text}`
  const source: CaptureSource = mapped === 'sms'
    ? smsBank(n.text)
    : (mapped ?? 'unknown')
  const defaultDate = formatDateToString(new Date(n.postTime))

  if (source === 'nu') {
    const p = body.match(NU_PURCHASE)
    if (p) {
      return { source, kind: 'purchase', amount: parseAmount(p[2]), description: p[1].trim(), date: defaultDate, paymentMethod: 'credit_card', matched: true }
    }
    const t = body.match(NU_TRANSFER)
    if (t) {
      return { source, kind: 'transfer', amount: parseAmount(body), description: `${t[1].trim()} (${t[2].trim()})`, date: defaultDate, paymentMethod: 'debit_card', matched: true }
    }
  } else if (source === 'nequi') {
    const m = body.match(NEQUI_TRANSFER)
    if (m) {
      return { source, kind: 'transfer', amount: parseAmount(m[1]), description: 'Envío de plata', date: defaultDate, paymentMethod: 'debit_card', matched: true }
    }
  } else if (source === 'rappi') {
    const m = body.match(RAPPI_PURCHASE)
    if (m) {
      return { source, kind: 'purchase', amount: parseAmount(m[2]), description: m[1].trim(), date: defaultDate, paymentMethod: 'credit_card', matched: true }
    }
  } else if (source === 'bancoomeva') {
    const m = body.match(BANCOOMEVA)
    if (m) {
      const paymentMethod: PaymentMethod = /^cr/i.test(m[1]) ? 'credit_card' : 'debit_card'
      return { source, kind: 'purchase', amount: parseAmount(m[6]), description: m[5].trim(), date: `${m[2]}-${m[3]}-${m[4]}`, paymentMethod, matched: true }
    }
  } else if (source === 'bancolombia') {
    const p = parseBancolombia(body)
    if (p) return { source, ...p, paymentMethod: 'debit_card', matched: true }
  }

  const title = n.title.trim()
  return {
    source,
    kind: 'purchase',
    amount: parseAmount(body),
    description: title || n.text.trim().slice(0, 60),
    date: defaultDate,
    matched: false,
  }
}
