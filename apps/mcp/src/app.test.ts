import { describe, it, expect, vi } from 'vitest'
import type { AddressInfo } from 'node:net'
import express from 'express'
import request from 'supertest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHash } from 'node:crypto'
import { createApp, type AuthWiring } from './app'
import type { Config } from './config'
import type { GoogleLogin } from './auth/google'
import { MemoryOAuthStore } from './auth/store'
import { createAuthWiring } from './auth/wiring'
import type { ToolDeps } from './tools/register'

const config: Config = {
  port: 0,
  publicBaseUrl: new URL('http://localhost'),
  firebase: { apiKey: 'k', authDomain: 'd', projectId: 'p', appId: 'a' },
  devNoAuth: true,
  allowedEmails: [],
  allowedRedirectUris: []
}

const tools: ToolDeps = {
  today: () => '2026-12-14',
  currentPeriodKey: () => '2026-11',
  recentPeriodKeys: () => [],
  periodInfo: key => ({ key, label: key, startDate: `${key}-24`, endDate: `${key}-28` }),
  loadPeriodTransactions: async () => [],
  loadTransactionsRange: async () => [],
  loadCategories: async () => [],
  loadRecurring: async () => [],
  loadPocketBalances: async () => ({}),
  loadCardStatuses: async () => []
}

describe('createApp', () => {
  it('sin auth fuera de modo dev se niega a crear la app', () => {
    expect(() => createApp({ ...config, devNoAuth: false }, { tools })).toThrow()
  })

  it('confía en un proxy solo con auth (Cloud Run)', () => {
    expect(createApp(config, { tools }).get('trust proxy')).toBe(false)
    const auth = { router: express.Router(), bearer: ((_req, _res, next) => next()) as AuthWiring['bearer'] }
    expect(createApp({ ...config, devNoAuth: false }, { tools, auth }).get('trust proxy')).toBe(1)
  })

  it('GET /healthz responde 200', async () => {
    await request(createApp(config, { tools })).get('/healthz').expect(200)
  })

  it('GET y DELETE /mcp responden 405', async () => {
    const app = createApp(config, { tools })
    await request(app).get('/mcp').expect(405)
    await request(app).delete('/mcp').expect(405)
  })

  it('con auth monta su router y protege POST /mcp con el bearer', async () => {
    const router = express.Router()
    router.get('/.well-known/test', (_req, res) => { res.send('ok') })
    const bearer = vi.fn((_req, res) => { res.status(401).end() }) as unknown as AuthWiring['bearer']
    const app = createApp({ ...config, devNoAuth: false }, { tools, auth: { router, bearer } })
    await request(app).get('/.well-known/test').expect(200, 'ok')
    await request(app).post('/mcp').send({}).expect(401)
    expect(bearer).toHaveBeenCalled()
  })

  it('sirve las tools por Streamable HTTP sin estado', async () => {
    const server = createApp(config, { tools }).listen(0)
    try {
      const { port } = server.address() as AddressInfo
      const url = new URL(`http://127.0.0.1:${port}/mcp`)
      // Dos clientes seguidos: cada request usa un servidor y transporte nuevos
      for (let i = 0; i < 2; i++) {
        const client = new Client({ name: 't', version: '0.0.0' })
        await client.connect(new StreamableHTTPClientTransport(url))
        const { tools: list } = await client.listTools()
        expect(list).toHaveLength(7)
        const res = await client.callTool({ name: 'get_liquidity_snapshot', arguments: {} })
        expect(res.isError).toBeFalsy()
        expect((res.structuredContent as { net: number }).net).toBe(0)
        await client.close()
      }
    } finally {
      server.close()
    }
  })
})

describe('createApp con OAuth', () => {
  const authConfig: Config = {
    ...config,
    devNoAuth: false,
    allowedEmails: ['hugo@gmail.com'],
    allowedRedirectUris: ['https://claude.ai/api/mcp/auth_callback'],
    google: { clientId: 'gid', clientSecret: 'gsecret' },
    tokenSecret: 's'.repeat(32)
  }
  const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
  const VERIFIER = 'v'.repeat(64)
  const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')

  function setup(claims: Awaited<ReturnType<GoogleLogin['verify']>> | Error) {
    const google: GoogleLogin = {
      authUrl: state => `https://accounts.google.test/auth?state=${state}`,
      verify: vi.fn(async () => {
        if (claims instanceof Error) throw claims
        return claims
      })
    }
    const app = createApp(authConfig, { tools, auth: createAuthWiring(authConfig, new MemoryOAuthStore(), google) })
    return { app, google }
  }

  /** Registra un cliente, inicia /authorize (página de consentimiento) y devuelve state y cookie. */
  async function startAuthorization(app: ReturnType<typeof createApp>, extra: Record<string, string> = {}) {
    const reg = await request(app).post('/register')
      .send({ redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] })
      .expect(201)
    const clientId = reg.body.client_id as string
    const auth = await request(app).get('/authorize').query({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      state: 'estado-cliente',
      ...extra
    }).expect(200)
    expect(auth.headers.location).toBeUndefined()
    const href = /href="([^"]+)"/.exec(auth.text)![1].replaceAll('&amp;', '&')
    const googleUrl = new URL(href)
    expect(googleUrl.origin).toBe('https://accounts.google.test')
    const setCookie = ([] as string[]).concat(auth.headers['set-cookie'] ?? [])
    const nonceCookie = setCookie.find(c => c.startsWith('mcp_oauth_nonce='))!
    expect(nonceCookie).toBeDefined()
    return { clientId, state: googleUrl.searchParams.get('state')!, cookie: nonceCookie.split(';')[0], setCookie: nonceCookie, consent: auth }
  }

  it('/register rechaza un redirect_uri fuera de la lista', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const res = await request(app).post('/register')
      .send({ redirect_uris: ['https://evil.example/cb'], token_endpoint_auth_method: 'none' })
      .expect(400)
    expect(res.body.error).toBe('invalid_redirect_uri')
  })

  it('/authorize muestra la página de consentimiento con cookie ligada al navegador', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const { consent, setCookie } = await startAuthorization(app)
    expect(consent.headers['content-type']).toMatch(/text\/html/)
    expect(consent.headers['cache-control']).toBe('no-store')
    expect(consent.headers['x-frame-options']).toBe('DENY')
    expect(consent.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(consent.text).toContain('Vas a dar acceso de solo lectura a los datos financieros del hogar')
    expect(consent.text).toContain('Continuar con Google')
    expect(consent.text).toContain('claude.ai')
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/Secure/i)
    expect(setCookie).toMatch(/SameSite=Lax/i)
    expect(setCookie).toMatch(/Path=\/oauth/)
    expect(setCookie).toMatch(/Max-Age=600/)
  })

  it('callback sin cookie → 400 sin redirect y sin llamar a Google', async () => {
    const { app, google } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const { state } = await startAuthorization(app)
    const res = await request(app).get('/oauth/google/callback').query({ state, code: 'g-code' }).expect(400)
    expect(res.headers.location).toBeUndefined()
    expect(google.verify).not.toHaveBeenCalled()
  })

  it('callback con cookie de otro navegador → 400 sin redirect', async () => {
    const { app, google } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const { state } = await startAuthorization(app)
    const res = await request(app).get('/oauth/google/callback')
      .set('Cookie', 'mcp_oauth_nonce=otro-valor').query({ state, code: 'g-code' }).expect(400)
    expect(res.headers.location).toBeUndefined()
    expect(google.verify).not.toHaveBeenCalled()
  })

  it('POST /mcp sin token → 401 con resource_metadata', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const res = await request(app).post('/mcp').send({}).expect(401)
    expect(res.headers['www-authenticate']).toContain('resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"')
  })

  it('GET /.well-known/oauth-authorization-server → 200 con endpoints bajo PUBLIC_BASE_URL', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const res = await request(app).get('/.well-known/oauth-authorization-server').expect(200)
    expect(res.body.authorization_endpoint).toBe('http://localhost/authorize')
    expect(res.body.registration_endpoint).toBe('http://localhost/register')
  })

  it('GET /.well-known/oauth-protected-resource/mcp anuncia el recurso /mcp', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const res = await request(app).get('/.well-known/oauth-protected-resource/mcp').expect(200)
    expect(res.body.resource).toBe('http://localhost/mcp')
    expect(res.body.authorization_servers).toEqual(['http://localhost/'])
  })

  it('/authorize rechaza un redirect_uri no registrado sin redirigir', async () => {
    const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
    const { clientId } = await startAuthorization(app)
    const res = await request(app).get('/authorize').query({
      client_id: clientId,
      redirect_uri: 'https://evil.test/cb',
      response_type: 'code',
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256'
    }).expect(400)
    expect(res.headers.location).toBeUndefined()
  })

  it('callback con correo no autorizado → 403 y sin redirect', async () => {
    const { app } = setup({ email: 'intruso@gmail.com', email_verified: true })
    const { state, cookie } = await startAuthorization(app)
    const res = await request(app).get('/oauth/google/callback').set('Cookie', cookie).query({ state, code: 'g-code' }).expect(403)
    expect(res.headers.location).toBeUndefined()
    expect(res.text).toBe('Este correo no tiene acceso')
  })

  it('callback con state ausente o desconocido → 400 sin redirect', async () => {
    const { app, google } = setup({ email: 'hugo@gmail.com', email_verified: true })
    for (const query of [{ code: 'g-code' }, { state: 'inventado', code: 'g-code' }]) {
      const res = await request(app).get('/oauth/google/callback').set('Cookie', 'mcp_oauth_nonce=x').query(query).expect(400)
      expect(res.headers.location).toBeUndefined()
    }
    expect(google.verify).not.toHaveBeenCalled()
  })

  it('callback con fallo de Google → 502 sin redirect', async () => {
    const { app } = setup(new Error('id token inválido'))
    const { state, cookie } = await startAuthorization(app)
    const res = await request(app).get('/oauth/google/callback').set('Cookie', cookie).query({ state, code: 'g-code' }).expect(502)
    expect(res.headers.location).toBeUndefined()
  })

  it('un token emitido para otro recurso se rechaza en /mcp; con resource=/mcp pasa', async () => {
    const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }
    for (const [resource, status] of [['http://localhost/otro', 401], ['http://localhost/mcp', 200]] as const) {
      const { app } = setup({ email: 'hugo@gmail.com', email_verified: true })
      const { clientId, state, cookie } = await startAuthorization(app, { resource })
      const cb = await request(app).get('/oauth/google/callback').set('Cookie', cookie).query({ state, code: 'g-code' }).expect(302)
      const code = new URL(cb.headers.location).searchParams.get('code')!
      const tok = await request(app).post('/token').type('form')
        .send({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: REDIRECT, resource })
        .expect(200)
      await request(app).post('/mcp')
        .set('Authorization', `Bearer ${tok.body.access_token}`)
        .set('Accept', 'application/json, text/event-stream')
        .send(initialize).expect(status)
    }
  })

  it('flujo completo: callback, /token con PKCE y POST /mcp con el access token', async () => {
    const { app } = setup({ email: 'Hugo@Gmail.com', email_verified: true })
    const { clientId, state, cookie } = await startAuthorization(app)
    const cb = await request(app).get('/oauth/google/callback').set('Cookie', cookie).query({ state, code: 'g-code' }).expect(302)
    // La cookie se borra al volver de Google
    expect(([] as string[]).concat(cb.headers['set-cookie'] ?? []).join()).toMatch(/mcp_oauth_nonce=;.*Expires=Thu, 01 Jan 1970/)
    const back = new URL(cb.headers.location)
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT)
    expect(back.searchParams.get('state')).toBe('estado-cliente')
    const code = back.searchParams.get('code')!

    // El state de Google ya se consumió
    await request(app).get('/oauth/google/callback').set('Cookie', cookie).query({ state, code: 'g-code' }).expect(400)

    // PKCE incorrecto se rechaza
    await request(app).post('/token').type('form')
      .send({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: 'x'.repeat(64), redirect_uri: REDIRECT })
      .expect(400)

    const tok = await request(app).post('/token').type('form')
      .send({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: REDIRECT })
      .expect(200)
    expect(tok.body.token_type).toBe('Bearer')

    await request(app).post('/mcp')
      .set('Authorization', `Bearer ${tok.body.access_token}`)
      .set('Accept', 'application/json, text/event-stream')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } })
      .expect(200)

    // El código no se puede volver a usar
    await request(app).post('/token').type('form')
      .send({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: VERIFIER, redirect_uri: REDIRECT })
      .expect(400)
  })
})
