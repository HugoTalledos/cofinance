import { existsSync } from 'node:fs'
import { createApp } from './app'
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

await startFirebaseSession(config)
const app = createApp(config, { tools: defaultToolDeps })
// En modo dev sin auth solo se escucha en localhost
const host = config.devNoAuth ? '127.0.0.1' : '0.0.0.0'
app.listen(config.port, host, () => {
  console.log(`Servidor MCP escuchando en http://${host}:${config.port}/mcp${config.devNoAuth ? ' (sin auth, solo dev)' : ''}`)
})
