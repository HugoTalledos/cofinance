import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Config } from './config'

const m = vi.hoisted(() => ({
  configureFirebase: vi.fn(),
  useFirebaseAuth: vi.fn(() => ({ fake: 'auth' })),
  signInWithCustomToken: vi.fn(async () => ({})),
  initializeApp: vi.fn(),
  createCustomToken: vi.fn(async () => 'custom-token')
}))

vi.mock('@cofinance/core', () => ({ configureFirebase: m.configureFirebase, useFirebaseAuth: m.useFirebaseAuth }))
vi.mock('firebase/auth', () => ({ signInWithCustomToken: m.signInWithCustomToken }))
vi.mock('firebase-admin/app', () => ({ initializeApp: m.initializeApp }))
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ createCustomToken: m.createCustomToken }) }))

const { startFirebaseSession } = await import('./firebase')

const base: Config = {
  port: 8787,
  publicBaseUrl: new URL('http://localhost:8787'),
  firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' },
  devNoAuth: true,
  allowedEmails: [],
  allowedRedirectUris: []
}

describe('startFirebaseSession', () => {
  beforeEach(() => vi.clearAllMocks())

  it('con emulador no hace login y usa el usuario simulado mcp-reader', async () => {
    await startFirebaseSession({ ...base, firestoreEmulatorHost: 'localhost:8080' })
    expect(m.configureFirebase).toHaveBeenCalledWith(base.firebase, {
      firestoreEmulatorHost: 'localhost:8080',
      emulatorMockUserId: 'mcp-reader'
    })
    expect(m.createCustomToken).not.toHaveBeenCalled()
    expect(m.signInWithCustomToken).not.toHaveBeenCalled()
  })

  it('sin emulador crea un custom token y hace login con él', async () => {
    await startFirebaseSession(base)
    expect(m.configureFirebase).toHaveBeenCalledWith(base.firebase)
    expect(m.initializeApp).toHaveBeenCalled()
    expect(m.createCustomToken).toHaveBeenCalledWith('mcp-reader', { role: 'mcp-reader' })
    expect(m.signInWithCustomToken).toHaveBeenCalledWith({ fake: 'auth' }, 'custom-token')
    expect(m.createCustomToken.mock.invocationCallOrder[0])
      .toBeLessThan(m.signInWithCustomToken.mock.invocationCallOrder[0])
  })
})
