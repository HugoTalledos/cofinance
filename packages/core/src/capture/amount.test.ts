import { describe, expect, it } from 'vitest'
import { parseAmount } from './amount'

describe('parseAmount', () => {
  it.each([
    ['$2.950,00', 2950], ['$7.000,00', 7000], ['$12,400.00', 12400],
    ['$1.000', 1000], ['$12,400', 12400], ['$225.916,00', 225916], ['$1.234.567,50', 1234568],
  ])('parseAmount(%s) = %d', (raw, expected) => expect(parseAmount(raw)).toBe(expected))
  it('sin dígitos devuelve null', () => expect(parseAmount('$')).toBeNull())
})
