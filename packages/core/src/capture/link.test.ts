import { describe, expect, it } from 'vitest'
import type { PendingTransaction } from '../types'
import { linkRecurring } from './link'

const pending = (fields: Partial<PendingTransaction> = {}): PendingTransaction => ({
  id: 'p1', source: 'nu', rawText: 'x', amount: 1000, description: 'Arriendo', date: '2026-12-01',
  capturedAt: 1, capturedBy: 'u1', ...fields
})

describe('linkRecurring', () => {
  it('fija id y nombre sin mutar el original', () => {
    const p = pending()
    const out = linkRecurring(p, { id: 'r1', name: 'Arriendo' })
    expect(out).toMatchObject({ recurringExpenseId: 'r1', recurringExpenseName: 'Arriendo' })
    expect(p.recurringExpenseId).toBeUndefined()
  })
  it('con null quita el vínculo', () => {
    const out = linkRecurring(pending({ recurringExpenseId: 'r1', recurringExpenseName: 'Arriendo' }), null)
    expect('recurringExpenseId' in out).toBe(false)
    expect('recurringExpenseName' in out).toBe(false)
  })
})
