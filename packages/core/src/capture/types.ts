import type { PaymentMethod } from '../types'

export interface CapturedNotification {
  id: string
  packageName: string
  title: string
  text: string
  postTime: number
}

export type CaptureSource = 'nu' | 'nequi' | 'rappi' | 'bancoomeva' | 'bancolombia' | 'unknown'

export interface ParsedPayment {
  source: CaptureSource
  kind: 'purchase' | 'transfer'
  amount: number | null
  description: string
  date: string // YYYY-MM-DD
  paymentMethod?: PaymentMethod
  /** true si lo reconoció un parser del origen; false en el respaldo genérico */
  matched: boolean
}
