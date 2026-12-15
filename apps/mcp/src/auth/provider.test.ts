import { describe, it, expect, vi, afterEach, type Mock } from 'vitest'
import type { Response } from 'express'
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js'
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import type { Config } from '../config'
import type { GoogleLogin } from './google'
import { CofinanceOAuthProvider } from './provider'
import { MemoryOAuthStore } from './store'

const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const T0 = new Date('2026-12-14T12:00:00-05:00')

function makeConfig(allowedEmails: string[] = ['a@x.co']): Config {
  return {
    port: 0,
    publicBaseUrl: new URL('https://mcp.example.com'),
    firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' },
    devNoAuth: false,
    allowedEmails,
    allowedRedirectUris: [REDIRECT],
    google: { clientId: 'gid', clientSecret: 'gsecret' },
    tokenSecret: 's'.repeat(32)
  }
}

function client(id = 'cliente-1'): OAuthClientInformationFull {
  return { client_id: id, redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' }
}

function setup(config = makeConfig()) {
  const store = new MemoryOAuthStore()
  const authUrl = vi.fn((state: string) => `https://accounts.google.test/auth?state=${state}`)
  const google: GoogleLogin = { authUrl, verify: vi.fn() }
  const provider = new CofinanceOAuthProvider({ store, google, config })
  return { store, provider, authUrl }
}

/** Respuesta falsa de express que captura la cookie y la página de consentimiento. */
function fakeRes() {
  type Fn = Mock<(...args: unknown[]) => unknown>
  const res = {} as Record<'cookie' | 'set' | 'status' | 'type' | 'send', Fn>
  for (const name of ['cookie', 'set', 'status', 'type', 'send'] as const) res[name] = vi.fn(() => res)
  return res
}

/** Inicia authorize y devuelve el state enviado a Google, el nonce de la cookie y la respuesta. */
async function startAuthorize(ctx: ReturnType<typeof setup>, c: OAuthClientInformationFull, state?: string) {
  const res = fakeRes()
  await ctx.provider.authorize(c, { redirectUri: REDIRECT, codeChallenge: 'reto', state, scopes: [] }, res as unknown as Response)
  const googleState = ctx.authUrl.mock.calls.at(-1)![0]
  const nonce = res.cookie.mock.calls.at(-1)![1] as string
  return { googleState, nonce, res }
}

/** Recorre authorize → callback (sin HTTP) y devuelve el código emitido. */
async function issueCode(
  ctx: ReturnType<typeof setup>,
  c: OAuthClientInformationFull,
  email = 'a@x.co'
): Promise<string> {
  await ctx.store.clients.put(c)
  const { googleState, nonce } = await startAuthorize(ctx, c, 'st-cliente')
  const pending = await ctx.provider.takePending(googleState, nonce)
  expect(pending).toBeDefined()
  return ctx.provider.issueAuthorizationCode(pending!, email)
}

afterEach(() => { vi.useRealTimers() })

describe('CofinanceOAuthProvider', () => {
  it('flujo completo: el código da tokens y el access token se verifica', async () => {
    const ctx = setup()
    const c = client()
    const code = await issueCode(ctx, c)
    expect(await ctx.provider.challengeForAuthorizationCode(c, code)).toBe('reto')
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, code, undefined, REDIRECT)
    expect(tokens.token_type).toBe('Bearer')
    expect(tokens.expires_in).toBe(3600)
    expect(tokens.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(tokens.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const info = await ctx.provider.verifyAccessToken(tokens.access_token)
    expect(info.clientId).toBe('cliente-1')
    expect(info.extra).toEqual({ email: 'a@x.co' })
    expect(typeof info.expiresAt).toBe('number')
  })

  it('código de un solo uso', async () => {
    const ctx = setup()
    const c = client()
    const code = await issueCode(ctx, c)
    await ctx.provider.exchangeAuthorizationCode(c, code)
    await expect(ctx.provider.exchangeAuthorizationCode(c, code)).rejects.toThrow()
    await expect(ctx.provider.challengeForAuthorizationCode(c, code)).rejects.toThrow()
  })

  it('el código de otro cliente se rechaza', async () => {
    const ctx = setup()
    const code = await issueCode(ctx, client('cliente-1'))
    const intruso = client('intruso')
    await ctx.store.clients.put(intruso)
    await expect(ctx.provider.challengeForAuthorizationCode(intruso, code)).rejects.toThrow()
    await expect(ctx.provider.exchangeAuthorizationCode(intruso, code)).rejects.toThrow()
  })

  it('el código con otro redirect_uri se rechaza', async () => {
    const ctx = setup()
    const c = client()
    const code = await issueCode(ctx, c)
    await expect(ctx.provider.exchangeAuthorizationCode(c, code, undefined, 'https://evil.test/cb')).rejects.toThrow()
  })

  it('código vencido se rechaza', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const ctx = setup()
    const c = client()
    const code = await issueCode(ctx, c)
    vi.setSystemTime(T0.getTime() + 5 * 60_000 + 1)
    await expect(ctx.provider.exchangeAuthorizationCode(c, code)).rejects.toThrow()
  })

  it('el pendiente es de un solo uso y vence a los 10 minutos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const ctx = setup()
    const c = client()
    await ctx.store.clients.put(c)
    const usado = await startAuthorize(ctx, c)
    expect(await ctx.provider.takePending(usado.googleState, usado.nonce)).toBeDefined()
    expect(await ctx.provider.takePending(usado.googleState, usado.nonce)).toBeUndefined()

    const viejo = await startAuthorize(ctx, c)
    vi.setSystemTime(T0.getTime() + 10 * 60_000 + 1)
    expect(await ctx.provider.takePending(viejo.googleState, viejo.nonce)).toBeUndefined()
    expect(await ctx.provider.takePending('inventado', viejo.nonce)).toBeUndefined()
  })

  it('el pendiente exige el nonce de la cookie del mismo navegador', async () => {
    const ctx = setup()
    const c = client()
    await ctx.store.clients.put(c)
    const a = await startAuthorize(ctx, c)
    const b = await startAuthorize(ctx, c)
    expect(await ctx.provider.takePending(a.googleState, b.nonce)).toBeUndefined()
    expect(await ctx.provider.takePending(b.googleState, '')).toBeUndefined()
    // Un intento fallido consume el pendiente
    expect(await ctx.provider.takePending(a.googleState, a.nonce)).toBeUndefined()
    expect(ctx.store.snapshot()).not.toContain(a.nonce)
  })

  it('authorize muestra el consentimiento en vez de redirigir y escapa los valores', async () => {
    const ctx = setup()
    const c = { ...client(), client_name: '<script>alert(1)</script>' }
    await ctx.store.clients.put(c)
    const { res, googleState, nonce } = await startAuthorize(ctx, c)
    expect(res.cookie).toHaveBeenCalledWith('mcp_oauth_nonce', nonce, expect.objectContaining({
      httpOnly: true, secure: true, sameSite: 'lax', path: '/oauth', maxAge: 10 * 60_000
    }))
    expect(res.set).toHaveBeenCalledWith(expect.objectContaining({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }))
    const html = res.send.mock.calls[0][0] as string
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('claude.ai')
    expect(html).toContain(`href="https://accounts.google.test/auth?state=${googleState}"`)
    expect(html).toContain('Vas a dar acceso de solo lectura a los datos financieros del hogar')
  })

  it('sin client_name muestra el client_id', async () => {
    const ctx = setup()
    const c = client('id-visible')
    await ctx.store.clients.put(c)
    const { res } = await startAuthorize(ctx, c)
    expect(res.send.mock.calls[0][0]).toContain('id-visible')
  })

  it('registerClient rechaza redirect_uris fuera de la lista', async () => {
    const { provider } = setup()
    const malo = { ...client('malo'), redirect_uris: [REDIRECT, 'https://evil.example/cb'] }
    await expect(provider.clientsStore.registerClient!(malo)).rejects.toMatchObject({ errorCode: 'invalid_redirect_uri' })
    expect(await provider.clientsStore.getClient('malo')).toBeUndefined()
  })

  it('access token vencido se rechaza', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const ctx = setup()
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    await expect(ctx.provider.verifyAccessToken(tokens.access_token)).resolves.toBeDefined()
    vi.setSystemTime(T0.getTime() + 60 * 60_000 + 1)
    await expect(ctx.provider.verifyAccessToken(tokens.access_token)).rejects.toBeInstanceOf(InvalidTokenError)
  })

  it('token desconocido se rechaza', async () => {
    const { provider } = setup()
    await expect(provider.verifyAccessToken('no-existe')).rejects.toBeInstanceOf(InvalidTokenError)
  })

  it('correo quitado de la lista invalida el token', async () => {
    const config = makeConfig(['a@x.co'])
    const ctx = setup(config)
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    const sinLista = new CofinanceOAuthProvider({ store: ctx.store, google: { authUrl: vi.fn(), verify: vi.fn() }, config: { ...config, allowedEmails: [] } })
    await expect(sinLista.verifyAccessToken(tokens.access_token)).rejects.toBeInstanceOf(InvalidTokenError)
    await expect(sinLista.exchangeRefreshToken(c, tokens.refresh_token!)).rejects.toThrow()
  })

  it('el store guarda hashes', async () => {
    const ctx = setup()
    const c = client()
    const code = await issueCode(ctx, c)
    expect(ctx.store.snapshot()).not.toContain(code)
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, code)
    const refreshed = await ctx.provider.exchangeRefreshToken(c, tokens.refresh_token!)
    const dump = ctx.store.snapshot()
    for (const value of [tokens.access_token, tokens.refresh_token!, refreshed.access_token, refreshed.refresh_token!]) {
      expect(dump).not.toContain(value)
    }
  })

  it('cambiar MCP_TOKEN_SECRET revoca los tokens', async () => {
    const config = makeConfig()
    const ctx = setup(config)
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    const otraClave = new CofinanceOAuthProvider({ store: ctx.store, google: { authUrl: vi.fn(), verify: vi.fn() }, config: { ...config, tokenSecret: 't'.repeat(32) } })
    await expect(otraClave.verifyAccessToken(tokens.access_token)).rejects.toBeInstanceOf(InvalidTokenError)
  })

  it('refresh rota', async () => {
    const ctx = setup()
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    const nuevos = await ctx.provider.exchangeRefreshToken(c, tokens.refresh_token!)
    expect(nuevos.refresh_token).not.toBe(tokens.refresh_token)
    await expect(ctx.provider.verifyAccessToken(nuevos.access_token)).resolves.toBeDefined()
    await expect(ctx.provider.exchangeRefreshToken(c, tokens.refresh_token!)).rejects.toThrow()
    await expect(ctx.provider.exchangeRefreshToken(c, nuevos.refresh_token!)).resolves.toBeDefined()
  })

  it('refresh vencido a los 30 días se rechaza', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const ctx = setup()
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    vi.setSystemTime(T0.getTime() + 30 * 24 * 60 * 60_000 + 1)
    await expect(ctx.provider.exchangeRefreshToken(c, tokens.refresh_token!)).rejects.toThrow()
  })

  it('el refresh de otro cliente se rechaza', async () => {
    const ctx = setup()
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    await expect(ctx.provider.exchangeRefreshToken(client('intruso'), tokens.refresh_token!)).rejects.toThrow()
  })

  it('no se confunden los tipos de token', async () => {
    const ctx = setup()
    const c = client()
    const tokens = await ctx.provider.exchangeAuthorizationCode(c, await issueCode(ctx, c))
    await expect(ctx.provider.verifyAccessToken(tokens.refresh_token!)).rejects.toBeInstanceOf(InvalidTokenError)
    await expect(ctx.provider.exchangeRefreshToken(c, tokens.access_token)).rejects.toThrow()
    // El access token sigue siendo válido tras el intento fallido
    await expect(ctx.provider.verifyAccessToken(tokens.access_token)).resolves.toBeDefined()
  })

  it('registerClient guarda el cliente y getClient lo devuelve', async () => {
    const { provider } = setup()
    const registered = await provider.clientsStore.registerClient!(client('nuevo'))
    expect(registered.client_id).toBe('nuevo')
    expect(await provider.clientsStore.getClient('nuevo')).toEqual(client('nuevo'))
    expect(await provider.clientsStore.getClient('otro')).toBeUndefined()
  })
})
