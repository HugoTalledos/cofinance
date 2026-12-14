import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Response } from 'express'
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js'
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js'
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js'
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { CustomOAuthError, InvalidGrantError, InvalidScopeError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import type { Config } from '../config'
import { isAllowed } from './allowlist'
import { CONSENT_HEADERS, renderConsentPage } from './consent'
import type { GoogleLogin } from './google'
import type { AuthorizationCodeEntry, OAuthStore, PendingAuthorization, TokenEntry } from './store'

const MINUTE = 60_000
const PENDING_TTL = 10 * MINUTE
const CODE_TTL = 5 * MINUTE
const ACCESS_TTL = 60 * MINUTE
const REFRESH_TTL = 30 * 24 * 60 * MINUTE

/** Cookie que liga el flujo de autorización al navegador que lo inició. */
export const NONCE_COOKIE = 'mcp_oauth_nonce'
export const NONCE_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'lax', path: '/oauth' } as const

/** Valor aleatorio de 32 bytes en base64url (tokens, códigos y state hacia Google). */
function randomValue(): string {
  return randomBytes(32).toString('base64url')
}

/**
 * Servidor OAuth 2.1 del MCP. La identidad la pone Google; el acceso lo decide
 * ALLOWED_EMAILS, que se revisa al emitir y en cada uso de un token.
 * PKCE lo valida el SDK con `challengeForAuthorizationCode` antes del canje.
 */
export class CofinanceOAuthProvider implements OAuthServerProvider {
  readonly clientsStore: OAuthRegisteredClientsStore
  private readonly store: OAuthStore
  private readonly google: GoogleLogin
  private readonly config: Config
  private readonly secret: string

  constructor({ store, google, config }: { store: OAuthStore; google: GoogleLogin; config: Config }) {
    if (!config.tokenSecret) throw new Error('Falta MCP_TOKEN_SECRET')
    this.store = store
    this.google = google
    this.config = config
    this.secret = config.tokenSecret
    this.clientsStore = {
      getClient: id => store.clients.get(id),
      // El SDK ya generó client_id (y secreto si aplica); solo se guarda si todos sus redirect_uris están permitidos
      registerClient: async client => {
        const full = client as OAuthClientInformationFull
        const ajeno = full.redirect_uris.find(uri => !config.allowedRedirectUris.includes(uri))
        if (ajeno !== undefined) {
          throw new CustomOAuthError('invalid_redirect_uri', `redirect_uri no permitido: ${ajeno}`)
        }
        await store.clients.put(full)
        return full
      }
    }
  }

  /**
   * Clave de almacenamiento: HMAC-SHA256 con MCP_TOKEN_SECRET, separado por tipo.
   * Así un access token nunca coincide con la clave de un refresh (ni viceversa)
   * y rotar el secreto invalida todo.
   */
  private key(kind: 'pending' | 'nonce' | 'code' | TokenEntry['kind'], value: string): string {
    return createHmac('sha256', this.secret).update(`${kind}:${value}`).digest('hex')
  }

  private emailAllowed(email: string): boolean {
    // El correo ya se verificó con Google al emitir; aquí solo se revisa la lista vigente
    return isAllowed({ email, email_verified: true }, this.config.allowedEmails)
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    // redirectUri ya lo validó el SDK contra los registrados del cliente
    const state = randomValue()
    const nonce = randomValue()
    const pending: PendingAuthorization = {
      clientId: client.client_id,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      clientState: params.state,
      scopes: params.scopes ?? [],
      resource: params.resource?.href ?? new URL('/mcp', this.config.publicBaseUrl).href,
      nonceHash: this.key('nonce', nonce),
      expiresAt: Date.now() + PENDING_TTL
    }
    await this.store.pending.put(this.key('pending', state), pending)

    // Página de consentimiento en lugar de redirigir directo a Google
    res.cookie(NONCE_COOKIE, nonce, { ...NONCE_COOKIE_OPTIONS, maxAge: PENDING_TTL })
    res.set(CONSENT_HEADERS)
    res.status(200).type('html').send(renderConsentPage({
      clientName: client.client_name || client.client_id,
      redirectHost: new URL(params.redirectUri).host,
      googleUrl: this.google.authUrl(state)
    }))
  }

  /**
   * Consume la autorización en curso asociada al `state` de Google, solo si `nonce`
   * (de la cookie) es el del navegador que la inició. undefined si no existe, venció
   * o el nonce no coincide; en todos los casos el pendiente queda consumido.
   */
  async takePending(state: string, nonce: string): Promise<PendingAuthorization | undefined> {
    const pending = await this.store.pending.take(this.key('pending', state))
    if (!pending || pending.expiresAt <= Date.now() || !nonce) return undefined
    const expected = Buffer.from(pending.nonceHash, 'hex')
    const actual = Buffer.from(this.key('nonce', nonce), 'hex')
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined
    return pending
  }

  /** Emite un código de autorización para un correo ya autorizado. */
  async issueAuthorizationCode(pending: PendingAuthorization, email: string): Promise<string> {
    const code = randomValue()
    const entry: AuthorizationCodeEntry = {
      clientId: pending.clientId,
      redirectUri: pending.redirectUri,
      codeChallenge: pending.codeChallenge,
      email: email.toLowerCase(),
      scopes: pending.scopes,
      resource: pending.resource,
      expiresAt: Date.now() + CODE_TTL
    }
    await this.store.codes.put(this.key('code', code), entry)
    return code
  }

  private validCode(entry: AuthorizationCodeEntry | undefined, client: OAuthClientInformationFull): AuthorizationCodeEntry {
    if (!entry || entry.expiresAt <= Date.now() || entry.clientId !== client.client_id) {
      throw new InvalidGrantError('Código de autorización inválido o vencido')
    }
    return entry
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, authorizationCode: string): Promise<string> {
    // Solo lectura: el código se consume en exchangeAuthorizationCode
    const entry = await this.store.codes.get(this.key('code', authorizationCode))
    return this.validCode(entry, client).codeChallenge
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    redirectUri?: string
  ): Promise<OAuthTokens> {
    // Se consume antes de validar: un código presentado por otro cliente queda invalidado
    const entry = this.validCode(await this.store.codes.take(this.key('code', authorizationCode)), client)
    if (redirectUri !== undefined && redirectUri !== entry.redirectUri) {
      throw new InvalidGrantError('redirect_uri no coincide con el de la autorización')
    }
    if (!this.emailAllowed(entry.email)) throw new InvalidGrantError('El correo ya no tiene acceso')
    return this.issueTokens(entry.clientId, entry.email, entry.scopes, entry.resource)
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[]): Promise<OAuthTokens> {
    // Rotación: el refresh se consume siempre, aunque luego falle la validación
    const entry = await this.store.tokens.take(this.key('refresh', refreshToken))
    if (!entry || entry.kind !== 'refresh' || entry.expiresAt <= Date.now() || entry.clientId !== client.client_id) {
      throw new InvalidGrantError('Refresh token inválido o vencido')
    }
    if (!this.emailAllowed(entry.email)) throw new InvalidGrantError('El correo ya no tiene acceso')
    if (scopes?.some(s => !entry.scopes.includes(s))) {
      throw new InvalidScopeError('No se pueden ampliar los scopes con un refresh')
    }
    return this.issueTokens(entry.clientId, entry.email, scopes ?? entry.scopes, entry.resource)
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const entry = await this.store.tokens.get(this.key('access', token))
    if (!entry || entry.kind !== 'access' || entry.expiresAt <= Date.now()) {
      throw new InvalidTokenError('Token inválido o vencido')
    }
    if (!this.emailAllowed(entry.email)) throw new InvalidTokenError('El correo ya no tiene acceso')
    return {
      token,
      clientId: entry.clientId,
      scopes: entry.scopes,
      expiresAt: Math.floor(entry.expiresAt / 1000),
      resource: entry.resource ? new URL(entry.resource) : undefined,
      extra: { email: entry.email }
    }
  }

  private async issueTokens(clientId: string, email: string, scopes: string[], resource?: string): Promise<OAuthTokens> {
    const now = Date.now()
    const accessToken = randomValue()
    const refreshToken = randomValue()
    const base = { clientId, email, scopes, resource }
    await Promise.all([
      this.store.tokens.put(this.key('access', accessToken), { ...base, kind: 'access', expiresAt: now + ACCESS_TTL }),
      this.store.tokens.put(this.key('refresh', refreshToken), { ...base, kind: 'refresh', expiresAt: now + REFRESH_TTL })
    ])
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL / 1000,
      refresh_token: refreshToken,
      ...(scopes.length > 0 ? { scope: scopes.join(' ') } : {})
    }
  }
}
