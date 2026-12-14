import { isCardConfigured } from '@cofinance/core'
import type { CreditCard } from '@cofinance/core'
import type { CardStatus } from './types'

/** Estado de una tarjeta. Sin configurar → deuda null (nunca 0). */
export const buildCardStatus = (card: CreditCard, debt: number | null): CardStatus => {
  const configured = isCardConfigured(card)
  const limit = card.creditLimit ?? null
  const d = configured ? debt : null
  return {
    id: card.id,
    bank: card.bank,
    configured,
    debt: d,
    openingBalance: card.openingBalance ?? null,
    creditLimit: limit,
    availableCredit: d != null && limit != null ? limit - d : null,
    utilizationPct: d != null && limit ? (d / limit) * 100 : null,
    statementDay: card.statementDay ?? null,
    paymentDay: card.paymentDay ?? null
  }
}
