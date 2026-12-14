import express from 'express'
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js'
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js'
import type { AuthWiring } from '../app'
import type { Config } from '../config'
import { isAllowed } from './allowlist'
import { GOOGLE_CALLBACK_PATH, type GoogleLogin } from './google'
import { CofinanceOAuthProvider, NONCE_COOKIE, NONCE_COOKIE_OPTIONS } from './provider'
import type { OAuthStore } from './store'

/** Valor de una cookie a partir de la cabecera Cookie (sin dependencias extra). */
function readCookie(header: string | undefined, name: string): string {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try { return decodeURIComponent(part.slice(eq + 1).trim()) } catch { return '' }
    }
  }
  return ''
}

/** Arma las rutas OAuth (SDK + callback de Google) y el middleware bearer para /mcp. */
export function createAuthWiring(config: Config, store: OAuthStore, google: GoogleLogin): AuthWiring {
  const provider = new CofinanceOAuthProvider({ store, google, config })
  const resourceServerUrl = new URL('/mcp', config.publicBaseUrl)
  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resourceServerUrl)

  const router = express.Router()
  router.use(mcpAuthRouter({ provider, issuerUrl: config.publicBaseUrl, resourceServerUrl }))

  router.get(GOOGLE_CALLBACK_PATH, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const text = (status: number, message: string) => { res.status(status).type('text/plain; charset=utf-8').send(message) }

    // La cookie solo sirve una vez: se borra pase lo que pase
    const nonce = readCookie(req.headers.cookie, NONCE_COOKIE)
    res.clearCookie(NONCE_COOKIE, NONCE_COOKIE_OPTIONS)
    if (!nonce) return text(400, 'Falta la cookie de la autorización: abre el enlace en el mismo navegador donde empezaste.')

    const state = typeof req.query.state === 'string' ? req.query.state : ''
    const pending = state ? await provider.takePending(state, nonce) : undefined
    if (!pending) return text(400, 'Solicitud de autorización inválida o vencida. Vuelve a conectar desde Claude.')

    const googleCode = typeof req.query.code === 'string' ? req.query.code : ''
    if (!googleCode) return text(400, 'Google no completó el inicio de sesión. Vuelve a conectar desde Claude.')

    let claims
    try {
      claims = await google.verify(googleCode)
    } catch (e) {
      console.error('Fallo verificando el login de Google:', e instanceof Error ? e.message : e)
      return text(502, 'No se pudo verificar el inicio de sesión con Google.')
    }

    if (!isAllowed(claims, config.allowedEmails)) return text(403, 'Este correo no tiene acceso')

    const code = await provider.issueAuthorizationCode(pending, claims.email!)
    const target = new URL(pending.redirectUri)
    target.searchParams.set('code', code)
    if (pending.clientState !== undefined) target.searchParams.set('state', pending.clientState)
    res.redirect(302, target.href)
  })

  return { router, bearer: requireBearerAuth({ verifier: provider, resourceMetadataUrl, expectedResource: resourceServerUrl }) }
}
