import { formatDateToString } from '../types'
import type { PaymentMethod } from '../types'
import { parseAmount } from './amount'
import type { CapturedNotification, CaptureSource, ParsedPayment } from './types'

export const CAPTURE_SOURCES: Record<string, Exclude<CaptureSource, 'unknown'> | 'sms'> = {
  'com.nu.production': 'nu',
  'com.nequi.MobileApp': 'nequi',
  'com.google.android.apps.messaging': 'sms',
  'com.samsung.android.messaging': 'sms',
}

const NU_PURCHASE = /Tu compra en (.+?) por (\$[\d.,]+)/i
const NU_TRANSFER = /Le enviaste a (.+?) en su cuenta de (.+?)\./i
const NEQUI_TRANSFER = /env[ií]o de plata por (\$[\d.,]+)/i
const BANCOOMEVA = /con T\.?\s?(Cr[eé]dito|D[eé]bito).*? el (\d{4})\/(\d{2})\/(\d{2}).*? en (.+?) por (\$[\d.,]+)/i

export function parseCapture(n: CapturedNotification): ParsedPayment {
  const mapped = CAPTURE_SOURCES[n.packageName]
  const body = `${n.title}\n${n.text}`
  const source: CaptureSource = mapped === 'sms'
    ? (/bancoomeva/i.test(body) ? 'bancoomeva' : 'unknown')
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
  } else if (source === 'bancoomeva') {
    const m = body.match(BANCOOMEVA)
    if (m) {
      const paymentMethod: PaymentMethod = /^cr/i.test(m[1]) ? 'credit_card' : 'debit_card'
      return { source, kind: 'purchase', amount: parseAmount(m[6]), description: m[5].trim(), date: `${m[2]}-${m[3]}-${m[4]}`, paymentMethod, matched: true }
    }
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
