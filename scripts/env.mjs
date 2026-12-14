import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const envPath = () => fileURLToPath(new URL('../apps/mobile/.env', import.meta.url))

/** Valor de una sola clave de apps/mobile/.env ('' si falta la clave o el archivo) */
export const readEnvKey = (key) => {
  let raw
  try {
    raw = readFileSync(envPath(), 'utf8')
  } catch {
    return ''
  }
  const line = raw.split('\n').find((l) => l.startsWith(`${key}=`))
  return line?.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') ?? ''
}

/** Lee solo NUXT_PUBLIC_FIREBASE_PROJECT_ID de apps/mobile/.env */
export const getProjectId = () => {
  const id = readEnvKey('NUXT_PUBLIC_FIREBASE_PROJECT_ID')
  if (!id) throw new Error('NUXT_PUBLIC_FIREBASE_PROJECT_ID no está en apps/mobile/.env')
  return id
}
