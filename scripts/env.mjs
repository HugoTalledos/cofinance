import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Lee solo NUXT_PUBLIC_FIREBASE_PROJECT_ID de apps/mobile/.env */
export const getProjectId = () => {
  const envPath = fileURLToPath(new URL('../apps/mobile/.env', import.meta.url))
  const line = readFileSync(envPath, 'utf8')
    .split('\n')
    .find((l) => l.startsWith('NUXT_PUBLIC_FIREBASE_PROJECT_ID='))
  const id = line?.split('=')[1]?.trim().replace(/^["']|["']$/g, '')
  if (!id) throw new Error('NUXT_PUBLIC_FIREBASE_PROJECT_ID no está en apps/mobile/.env')
  return id
}
