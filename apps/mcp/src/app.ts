import express from 'express'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import type { Config } from './config'
import { registerTools, type ToolDeps } from './tools/register'

/** Piezas de autenticación (las implementa la capa OAuth). */
export interface AuthWiring {
  router: express.Router
  bearer: express.RequestHandler
}

const SERVER_INFO = { name: 'cofinance', version: '0.1.0' }

/** Crea la app HTTP. Sin `auth` solo se permite en modo dev (MCP_DEV_NO_AUTH=1). */
export function createApp(config: Config, deps: { tools: ToolDeps; auth?: AuthWiring }): express.Express {
  if (!deps.auth && !config.devNoAuth) {
    throw new Error('Falta la autenticación: /mcp no puede quedar abierto fuera de modo dev')
  }

  const app = express()
  app.disable('x-powered-by')
  // Con auth se despliega detrás de un proxy (Cloud Run): req.ip sale de X-Forwarded-For (rate limit del SDK)
  if (!config.devNoAuth) app.set('trust proxy', 1)

  app.get('/healthz', (_req, res) => { res.status(200).send('ok') })

  if (deps.auth) app.use(deps.auth.router)

  const protect: express.RequestHandler[] = deps.auth ? [deps.auth.bearer] : []

  // Sin estado: un servidor y un transporte nuevos por request
  app.post('/mcp', ...protect, express.json(), async (req, res) => {
    const server = new McpServer(SERVER_INFO)
    registerTools(server, deps.tools)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (e) {
      console.error('Error atendiendo /mcp:', e)
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Error interno' }, id: null })
      }
    }
  })

  const methodNotAllowed: express.RequestHandler = (_req, res) => {
    res.status(405).set('Allow', 'POST')
      .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Método no permitido' }, id: null })
  }
  app.get('/mcp', methodNotAllowed)
  app.delete('/mcp', methodNotAllowed)

  return app
}
