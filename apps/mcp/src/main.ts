import { existsSync } from 'node:fs'
import { createApp, type AuthWiring } from './app'
import { createGoogleLogin } from './auth/google'
import { FirestoreOAuthStore } from './auth/store'
import { createAuthWiring } from './auth/wiring'
import { loadConfig, type Config } from './config'
import { startFirebaseSession } from './firebase'
import { defaultToolDeps } from './tools/register'

if (existsSync('.env')) process.loadEnvFile('.env')

let config: Config
try {
  config = loadConfig(process.env)
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
}

try {
  await startFirebaseSession(config)
} catch (e) {
  console.error(`No se pudo iniciar la sesión de Firebase: ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}

// firebase-admin ya quedó inicializado por startFirebaseSession (fuera del emulador)
let auth: AuthWiring | undefined
if (!config.devNoAuth) {
  try {
    auth = createAuthWiring(config, new FirestoreOAuthStore(), createGoogleLogin(config))
  } catch (e) {
    console.error(`No se pudo iniciar OAuth: ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  }
}
const app = createApp(config, { tools: defaultToolDeps, auth })
// En modo dev sin auth solo se escucha en localhost
const host = config.devNoAuth ? '127.0.0.1' : '0.0.0.0'
app.listen(config.port, host, () => {
  console.log(`Servidor MCP escuchando en http://${host}:${config.port}/mcp${config.devNoAuth ? ' (sin auth, solo dev)' : ''}`)
})
