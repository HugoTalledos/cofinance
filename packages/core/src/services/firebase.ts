import { initializeApp, type FirebaseApp, type FirebaseOptions, getApps } from 'firebase/app'
import { getFirestore, connectFirestoreEmulator, type Firestore } from 'firebase/firestore'
import { getAuth, type Auth } from 'firebase/auth'

let app: FirebaseApp | null = null
let db: Firestore | null = null
let auth: Auth | null = null
let firebaseOptions: FirebaseOptions | null = null
let firestoreEmulatorHost: string | undefined
let emulatorMockUserId: string | undefined

/**
 * Registra la configuración de Firebase. Cada app la llama una vez al arrancar
 * (en mobile: plugins/firebase.client.ts) antes de usar cualquier servicio.
 */
export const configureFirebase = (
  options: FirebaseOptions,
  dev?: { firestoreEmulatorHost?: string; emulatorMockUserId?: string }
): void => {
  firebaseOptions = options
  firestoreEmulatorHost = dev?.firestoreEmulatorHost
  emulatorMockUserId = dev?.emulatorMockUserId
}

/**
 * Inicializa Firebase con la configuración registrada en configureFirebase()
 * Usa singleton para evitar múltiples inicializaciones
 * Funciona tanto en el navegador como en Node (p. ej. el servidor MCP)
 */
export const initializeFirebase = (): FirebaseApp | null => {
  // Usamos la variable singleton 'app' para no llamar a getApps() innecesariamente
  if (app) {
    return app
  }

  const existingApps = getApps()
  if (existingApps.length > 0) {
    app = existingApps[0]
    return app
  }

  if (!firebaseOptions) {
    throw new Error('Firebase no configurado: llama configureFirebase() primero')
  }

  app = initializeApp(firebaseOptions)
  return app
}

/**
 * Obtiene la instancia de Firestore
 */
export const getFirestoreInstance = (): Firestore | null => {
  if (!db) {
    const firebaseApp = initializeFirebase()
    if (firebaseApp) {
      db = getFirestore(firebaseApp)
      if (firestoreEmulatorHost) {
        const [host, port] = firestoreEmulatorHost.split(':')
        if (emulatorMockUserId) {
          connectFirestoreEmulator(db, host, Number(port), { mockUserToken: { sub: emulatorMockUserId } })
        } else {
          connectFirestoreEmulator(db, host, Number(port))
        }
      }
    }
  }
  return db
}

/**
 * Obtiene la instancia de Auth
 */
export const getAuthInstance = (): Auth | null => { 
  if (!auth) {
    const firebaseApp = initializeFirebase()
    if (firebaseApp) {
      auth = getAuth(firebaseApp)
    }
  }
  return auth
}


/**
 * Exporta la instancia de Firestore para uso directo
 */
export const useFirestoreDb = (): Firestore | null => {
  return getFirestoreInstance()
}

/**
 * Exporta la instancia de Auth para uso directo
 */
export const useFirebaseAuth = (): Auth | null => {
  return getAuthInstance()
}

/**
 * Nombres de colecciones de Firestore
 */
export const COLLECTIONS = {
  CATEGORIES: 'categories',
  TRANSACTIONS: 'transactions',
  MONTHLY_SUMMARY: 'monthly_summary',
  RECURRING_EXPENSES: 'recurring_expenses',
  CREDIT_CARDS: 'credit_cards',
  PENDING_TRANSACTIONS: 'pending_transactions',
  MERCHANT_CATEGORIES: 'merchant_categories'
} as const
