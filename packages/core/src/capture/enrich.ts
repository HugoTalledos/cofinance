import type { CreditCard, RecurringExpense, MerchantCategory, PendingTransaction } from '../types'
import type { CapturedNotification } from './types'
import { parseCapture } from './parsers'

export interface EnrichContext {
  cards: CreditCard[]
  recurring: RecurringExpense[]
  merchantCategories: Record<string, MerchantCategory>
}

export function normalizeMerchant(name: string): string {
  let s = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\//g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  let prev: string
  do {
    prev = s
    s = s.replace(/\s+\d+$/, '').trim()
  } while (s !== prev)
  return s
}

/** Nombre normalizado mínimo de un recurrente para emparejar por contención */
const MIN_RECURRING_NAME = 4

export function buildPendingTransaction(
  n: CapturedNotification,
  ctx: EnrichContext,
  capturedBy = ''
): PendingTransaction {
  const parsed = parseCapture(n)
  const p: PendingTransaction = {
    id: n.id,
    source: parsed.source,
    rawText: n.title + '\n' + n.text,
    amount: parsed.amount,
    description: parsed.description,
    date: parsed.date,
    capturedAt: n.postTime,
    capturedBy,
  }
  if (parsed.paymentMethod) p.paymentMethod = parsed.paymentMethod

  if (parsed.paymentMethod === 'credit_card' && parsed.source !== 'unknown') {
    const re = new RegExp(`\\b${parsed.source}\\b`)
    const card = ctx.cards.find(c => re.test(normalizeMerchant(c.bank)))
    if (card) {
      p.creditCardId = card.id
      p.creditCardBank = card.bank
    }
  }

  // Solo con un parser del origen: el respaldo genérico usa el título como detalle,
  // que no identifica al comercio y contaminaría la memoria de categorías
  const key = parsed.matched && parsed.kind === 'purchase' ? normalizeMerchant(parsed.description) : ''
  if (!key) return p
  p.merchantKey = key

  const recurring = ctx.recurring.find(r => {
    const rn = normalizeMerchant(r.name)
    return rn.length >= MIN_RECURRING_NAME && (key.includes(rn) || rn.includes(key))
  })
  if (recurring) {
    p.recurringExpenseId = recurring.id
    p.recurringExpenseName = recurring.name
  }

  const remembered = ctx.merchantCategories[key]
  if (remembered) {
    p.suggestedCategoryId = remembered.categoryId
    p.suggestedCategoryName = remembered.categoryName
  } else if (recurring?.categoryId) {
    p.suggestedCategoryId = recurring.categoryId
    p.suggestedCategoryName = recurring.categoryName
  }
  return p
}
