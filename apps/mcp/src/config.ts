export interface Config {
  port: number
  publicBaseUrl: URL
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string }
  firestoreEmulatorHost?: string
  devNoAuth: boolean
  allowedEmails: string[]
  /** redirect_uris que se aceptan en el registro dinámico de clientes OAuth. */
  allowedRedirectUris: string[]
  google?: { clientId: string; clientSecret: string }
  tokenSecret?: string
}

const TIMEZONE = 'America/Bogota'
const DEFAULT_REDIRECT_URIS = [
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback'
]

/** Lee y valida la configuración. Lanza Error con mensaje legible si es inválida. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const devNoAuth = env.MCP_DEV_NO_AUTH === '1'
  if (devNoAuth && env.NODE_ENV === 'production') {
    throw new Error('MCP_DEV_NO_AUTH=1 no está permitido con NODE_ENV=production')
  }
  if (env.TZ !== TIMEZONE) {
    throw new Error(`TZ debe ser ${TIMEZONE} (actual: ${env.TZ ?? 'sin definir'})`)
  }

  const firestoreEmulatorHost = env.FIRESTORE_EMULATOR_HOST_CLIENT?.trim() || undefined
  if (firestoreEmulatorHost && !devNoAuth) {
    throw new Error('El emulador solo se admite con MCP_DEV_NO_AUTH=1')
  }

  const required = (name: string): string => {
    const value = env[name]?.trim()
    if (!value) throw new Error(`Falta la variable ${name}`)
    return value
  }

  const port = env.PORT?.trim() ? Number(env.PORT) : 8787
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`PORT inválido: ${env.PORT}`)
  }

  const baseUrlRaw = devNoAuth
    ? (env.PUBLIC_BASE_URL?.trim() || `http://localhost:${port}`)
    : required('PUBLIC_BASE_URL')
  let publicBaseUrl: URL
  try {
    publicBaseUrl = new URL(baseUrlRaw)
  } catch {
    throw new Error(`PUBLIC_BASE_URL no es una URL válida: ${baseUrlRaw}`)
  }

  const firebase = {
    apiKey: required('FIREBASE_API_KEY'),
    authDomain: required('FIREBASE_AUTH_DOMAIN'),
    projectId: required('FIREBASE_PROJECT_ID'),
    appId: required('FIREBASE_APP_ID')
  }

  const allowedEmails = (env.ALLOWED_EMAILS ?? '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean)

  const redirectList = (env.ALLOWED_REDIRECT_URIS ?? '').split(',').map(u => u.trim()).filter(Boolean)
  const allowedRedirectUris = redirectList.length > 0 ? redirectList : DEFAULT_REDIRECT_URIS

  const config: Config = {
    port,
    publicBaseUrl,
    firebase,
    firestoreEmulatorHost,
    devNoAuth,
    allowedEmails,
    allowedRedirectUris
  }

  if (!devNoAuth) {
    if (allowedEmails.length === 0) throw new Error('Falta ALLOWED_EMAILS (lista de correos separada por comas)')
    config.google = { clientId: required('GOOGLE_CLIENT_ID'), clientSecret: required('GOOGLE_CLIENT_SECRET') }
    const secret = required('MCP_TOKEN_SECRET')
    if (secret.length < 32) throw new Error('MCP_TOKEN_SECRET debe tener al menos 32 caracteres')
    config.tokenSecret = secret
  }

  return config
}
