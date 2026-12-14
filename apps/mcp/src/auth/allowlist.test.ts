import { describe, it, expect } from 'vitest'
import { isAllowed } from './allowlist'

describe('isAllowed', () => {
  const allowed = ['hugo@gmail.com']

  it('acepta un correo verificado de la lista sin distinguir mayúsculas', () => {
    expect(isAllowed({ email: 'Hugo@Gmail.com', email_verified: true }, allowed)).toBe(true)
  })

  it('rechaza un correo no verificado', () => {
    expect(isAllowed({ email: 'hugo@gmail.com', email_verified: false }, allowed)).toBe(false)
  })

  it('rechaza si falta email_verified', () => {
    expect(isAllowed({ email: 'hugo@gmail.com' }, allowed)).toBe(false)
  })

  it('rechaza sin correo', () => {
    expect(isAllowed({ email_verified: true }, allowed)).toBe(false)
  })

  it('rechaza un correo fuera de la lista', () => {
    expect(isAllowed({ email: 'otro@gmail.com', email_verified: true }, allowed)).toBe(false)
  })
})
