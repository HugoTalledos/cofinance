import { describe, it, expect } from 'vitest'
import { loadConfig } from './config'

const base: NodeJS.ProcessEnv = {
  TZ: 'America/Bogota',
  NODE_ENV: 'production',
  PUBLIC_BASE_URL: 'https://mcp.example.com',
  FIREBASE_API_KEY: 'k',
  FIREBASE_AUTH_DOMAIN: 'd.firebaseapp.com',
  FIREBASE_PROJECT_ID: 'p',
  FIREBASE_APP_ID: 'a',
  ALLOWED_EMAILS: 'hugo@gmail.com',
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  MCP_TOKEN_SECRET: 'x'.repeat(32)
}

describe('loadConfig', () => {
  it('carga una configuración válida con valores por defecto', () => {
    const c = loadConfig(base)
    expect(c.port).toBe(8787)
    expect(c.publicBaseUrl.href).toBe('https://mcp.example.com/')
    expect(c.devNoAuth).toBe(false)
    expect(c.google).toEqual({ clientId: 'id', clientSecret: 'secret' })
  })

  it('lanza si MCP_DEV_NO_AUTH=1 y NODE_ENV=production', () => {
    expect(() => loadConfig({ ...base, MCP_DEV_NO_AUTH: '1' })).toThrow(/MCP_DEV_NO_AUTH/)
  })

  it('lanza si TZ no es America/Bogota', () => {
    expect(() => loadConfig({ ...base, TZ: 'UTC' })).toThrow(/America\/Bogota/)
  })

  it('normaliza ALLOWED_EMAILS', () => {
    const c = loadConfig({ ...base, ALLOWED_EMAILS: ' Hugo@Gmail.com, b@x.co ' })
    expect(c.allowedEmails).toEqual(['hugo@gmail.com', 'b@x.co'])
  })

  it('lanza sin ALLOWED_EMAILS cuando hay auth', () => {
    expect(() => loadConfig({ ...base, ALLOWED_EMAILS: '' })).toThrow(/ALLOWED_EMAILS/)
  })

  it('con devNoAuth no exige google ni tokenSecret', () => {
    const env: NodeJS.ProcessEnv = { ...base, NODE_ENV: 'development', MCP_DEV_NO_AUTH: '1' }
    delete env.GOOGLE_CLIENT_ID
    delete env.GOOGLE_CLIENT_SECRET
    delete env.MCP_TOKEN_SECRET
    delete env.PUBLIC_BASE_URL
    delete env.ALLOWED_EMAILS
    const c = loadConfig(env)
    expect(c.devNoAuth).toBe(true)
    expect(c.google).toBeUndefined()
    expect(c.tokenSecret).toBeUndefined()
  })

  it('lanza si MCP_TOKEN_SECRET tiene menos de 32 caracteres', () => {
    expect(() => loadConfig({ ...base, MCP_TOKEN_SECRET: 'corto' })).toThrow(/MCP_TOKEN_SECRET/)
  })

  it('lanza si falta una variable de Firebase', () => {
    expect(() => loadConfig({ ...base, FIREBASE_PROJECT_ID: '' })).toThrow(/FIREBASE_PROJECT_ID/)
  })

  it('ALLOWED_REDIRECT_URIS por defecto son los callbacks de Claude', () => {
    expect(loadConfig(base).allowedRedirectUris).toEqual([
      'https://claude.ai/api/mcp/auth_callback',
      'https://claude.com/api/mcp/auth_callback'
    ])
  })

  it('ALLOWED_REDIRECT_URIS se lee separado por comas', () => {
    const c = loadConfig({ ...base, ALLOWED_REDIRECT_URIS: ' https://a.example/cb , https://b.example/cb ,' })
    expect(c.allowedRedirectUris).toEqual(['https://a.example/cb', 'https://b.example/cb'])
  })

  it('lanza si se usa el emulador con auth', () => {
    expect(() => loadConfig({ ...base, FIRESTORE_EMULATOR_HOST_CLIENT: 'localhost:8080' }))
      .toThrow('El emulador solo se admite con MCP_DEV_NO_AUTH=1')
  })

  it('el emulador se admite con MCP_DEV_NO_AUTH=1', () => {
    const c = loadConfig({ ...base, NODE_ENV: 'development', MCP_DEV_NO_AUTH: '1', FIRESTORE_EMULATOR_HOST_CLIENT: 'localhost:8080' })
    expect(c.firestoreEmulatorHost).toBe('localhost:8080')
  })

  it('lanza si PORT no es válido', () => {
    expect(() => loadConfig({ ...base, PORT: 'abc' })).toThrow(/PORT/)
  })
})
