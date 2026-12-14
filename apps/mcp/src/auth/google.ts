import { OAuth2Client } from 'google-auth-library'
import type { Config } from '../config'
import type { EmailClaims } from './allowlist'

/** Inicio de sesión con Google (abstracto para poder probarlo sin red). */
export interface GoogleLogin {
  /** URL de consentimiento de Google; `state` vuelve intacto al callback. */
  authUrl(state: string): string
  /** Canjea el código de Google y devuelve los claims del ID token ya verificado. */
  verify(code: string): Promise<EmailClaims>
}

export const GOOGLE_CALLBACK_PATH = '/oauth/google/callback'

export function createGoogleLogin(config: Config): GoogleLogin {
  if (!config.google) throw new Error('Falta la configuración de Google OAuth')
  const { clientId, clientSecret } = config.google
  const redirectUri = new URL(GOOGLE_CALLBACK_PATH, config.publicBaseUrl).href
  const client = new OAuth2Client({ clientId, clientSecret, redirectUri })

  return {
    authUrl: state => client.generateAuthUrl({ scope: ['openid', 'email'], state, prompt: 'select_account' }),
    async verify(code) {
      const { tokens } = await client.getToken(code)
      if (!tokens.id_token) throw new Error('Google no devolvió un ID token')
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId })
      const payload = ticket.getPayload()
      return { email: payload?.email, email_verified: payload?.email_verified }
    }
  }
}
