import { configureFirebase, useFirebaseAuth } from '@cofinance/core'
import { signInWithCustomToken } from 'firebase/auth'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import type { Config } from './config'

/** Identidad de servicio con la que el servidor lee Firestore (las reglas la autorizan por el claim role). */
const READER_UID = 'mcp-reader'

/**
 * Configura el SDK cliente de Firebase y abre la sesión de lectura.
 * Con emulador: usuario simulado, sin login. En producción: custom token firmado
 * con firebase-admin (credenciales por defecto) y login con él.
 */
export async function startFirebaseSession(config: Config): Promise<void> {
  if (config.firestoreEmulatorHost) {
    configureFirebase(config.firebase, {
      firestoreEmulatorHost: config.firestoreEmulatorHost,
      emulatorMockUserId: READER_UID
    })
    return
  }
  configureFirebase(config.firebase)
  initializeApp()
  const token = await getAuth().createCustomToken(READER_UID, { role: READER_UID })
  const auth = useFirebaseAuth()
  if (!auth) throw new Error('No se pudo inicializar Firebase Auth')
  await signInWithCustomToken(auth, token)
}
