import { beforeEach, afterEach, it, expect, vi } from 'vitest'

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({ name: 'app' })),
  getApps: vi.fn(() => [])
}))
vi.mock('firebase/auth', () => ({ getAuth: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({ kind: 'db' })),
  connectFirestoreEmulator: vi.fn()
}))

const opts = { apiKey: 'k', projectId: 'p' }

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal('window', {})
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('conecta al emulador una sola vez con host y puerto numérico', async () => {
  const { connectFirestoreEmulator, getFirestore } = await import('firebase/firestore')
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts, { firestoreEmulatorHost: '192.168.1.20:8080' })
  const db = getFirestoreInstance()
  getFirestoreInstance()
  expect(getFirestore).toHaveBeenCalledTimes(1)
  expect(connectFirestoreEmulator).toHaveBeenCalledTimes(1)
  expect(connectFirestoreEmulator).toHaveBeenCalledWith(db, '192.168.1.20', 8080)
})

it('no conecta al emulador sin dev', async () => {
  const { connectFirestoreEmulator } = await import('firebase/firestore')
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts)
  getFirestoreInstance()
  expect(connectFirestoreEmulator).not.toHaveBeenCalled()
})

it('inicializa Firestore sin window (Node)', async () => {
  vi.unstubAllGlobals()
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts)
  expect(getFirestoreInstance()).toEqual({ kind: 'db' })
})

it('pasa mockUserToken al emulador cuando se indica', async () => {
  const { connectFirestoreEmulator } = await import('firebase/firestore')
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts, { firestoreEmulatorHost: 'localhost:8080', emulatorMockUserId: 'mcp-reader' })
  const db = getFirestoreInstance()
  expect(connectFirestoreEmulator).toHaveBeenCalledWith(db, 'localhost', 8080, { mockUserToken: { sub: 'mcp-reader' } })
})
