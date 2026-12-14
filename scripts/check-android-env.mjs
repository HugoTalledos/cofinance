import { readEnvKey } from './env.mjs'

// Impide hornear el host del emulador en un APK de uso diario.
// Solo lee NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST (process.env o apps/mobile/.env).
const KEY = 'NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST'
const host = process.env[KEY] || readEnvKey(KEY)

if (host && process.env.ALLOW_EMULATOR !== '1') {
  console.error(`\n✖ ${KEY} está definido (${host}).`)
  console.error('  El APK apuntaría al emulador de Firestore y no a la base real.')
  console.error(`  Vacía ${KEY} en apps/mobile/.env (y en el entorno) para un build de uso diario,`)
  console.error('  o ejecuta con ALLOW_EMULATOR=1 si de verdad quieres un build contra el emulador.\n')
  process.exit(1)
}
if (host) console.warn(`⚠ Build contra el emulador (${host}) por ALLOW_EMULATOR=1`)
