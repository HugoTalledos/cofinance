import type { CaptureSource } from '../capture/types'
import type { PaymentMethod } from './transaction'

/** Pago capturado de una notificación, pendiente de confirmar por el usuario */
export interface PendingTransaction {
  id: string
  source: CaptureSource
  rawText: string
  amount: number | null
  description: string
  date: string
  paymentMethod?: PaymentMethod
  creditCardId?: string
  creditCardBank?: string
  merchantKey?: string
  suggestedCategoryId?: string
  suggestedCategoryName?: string
  recurringExpenseId?: string
  recurringExpenseName?: string
  capturedAt: number
  /** uid del usuario que sincronizó la captura */
  capturedBy: string
}

/** Categoría recordada para un comercio (clave = merchantKey) */
export interface MerchantCategory {
  categoryId: string
  categoryName: string
  updatedAt: number
}
