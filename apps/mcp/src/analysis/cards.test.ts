import { describe, it, expect } from 'vitest'
import { buildCardStatus } from './cards'

const card = { id: 'c1', bank: 'Bancolombia', createdAt: 0, openingBalance: 0, trackingStartDate: '2026-01-01' }

describe('buildCardStatus', () => {
  it('calcula cupo disponible y utilización', () => {
    const s = buildCardStatus({ ...card, creditLimit: 5_000_000 }, 1_500_000)
    expect(s.availableCredit).toBe(3_500_000)
    expect(s.utilizationPct).toBe(30)
  })
  it('sin creditLimit deja cupo, disponible y utilización en null', () => {
    const s = buildCardStatus(card, 1_500_000)
    expect(s.creditLimit).toBeNull()
    expect(s.availableCredit).toBeNull()
    expect(s.utilizationPct).toBeNull()
  })
  it('tarjeta sin configurar → configured false y debt null', () => {
    const s = buildCardStatus({ id: 'c2', bank: 'X', createdAt: 0 }, 123)
    expect(s.configured).toBe(false)
    expect(s.debt).toBeNull()
  })
})
