import type { TransactionInput } from '@cofinance/core'
import type { MovementPayload } from '~/pages/modules/CreateMovementForm.type'

/**
 * Arma el TransactionInput a partir del payload del formulario.
 * 'iso' conserva el comportamiento de registrar.vue (ISO completo);
 * 'key' usa la fecha civil YYYY-MM-DD (payload.dateKey).
 */
export function movementToTransaction(
  payload: MovementPayload,
  user: { uid: string; displayName: string | null } | null,
  dateFormat: 'iso' | 'key',
): TransactionInput {
  return {
    userId: user?.uid || '',
    username: user?.displayName || '',
    categoryId: payload.type === 'income' ? '' : payload.category.id,
    categoryName: payload.type === 'income' ? '' : payload.category.name,
    amount: payload.value,
    description: payload.detail,
    date: dateFormat === 'iso' ? payload.date.toISOString() : payload.dateKey,
    month: '',
    type: payload.type as TransactionInput['type'],
    // Firestore rechaza campos undefined: en ingresos el campo no se envía
    ...(payload.paymentMethod && { paymentMethod: payload.paymentMethod }),
    ...(payload.creditCard && {
      creditCardId: payload.creditCard.id,
      creditCardBank: payload.creditCard.bank,
    }),
    ...(payload.sourcePocket && {
      sourcePocketId: payload.sourcePocket.id,
      sourcePocketName: payload.sourcePocket.name,
    }),
  }
}
