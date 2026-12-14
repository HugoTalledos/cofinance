import { getFirestore, Timestamp, type DocumentData, type Firestore } from 'firebase-admin/firestore'
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js'

/**
 * Persistencia del servidor OAuth. Las claves de `pending`, `codes` y `tokens`
 * llegan ya hasheadas (HMAC) desde el provider: el store nunca ve un valor en claro.
 * El store no valida vencimientos; eso lo hace el provider.
 */

/** Autorización en curso mientras el usuario inicia sesión en Google (TTL 10 min). */
export interface PendingAuthorization {
  clientId: string
  redirectUri: string
  codeChallenge: string
  /** `state` original del cliente OAuth, se le devuelve tal cual. */
  clientState?: string
  scopes: string[]
  resource?: string
  /** HMAC del nonce de la cookie que liga el flujo al navegador que lo inició. */
  nonceHash: string
  expiresAt: number
}

/** Código de autorización emitido tras el login (TTL 5 min, un solo uso). */
export interface AuthorizationCodeEntry {
  clientId: string
  redirectUri: string
  codeChallenge: string
  email: string
  scopes: string[]
  resource?: string
  expiresAt: number
}

export interface TokenEntry {
  kind: 'access' | 'refresh'
  clientId: string
  email: string
  scopes: string[]
  resource?: string
  /** Milisegundos desde epoch. */
  expiresAt: number
}

/** Colección clave → valor con lectura que consume (atómica). */
export interface SingleUseCollection<T> {
  put(key: string, value: T): Promise<void>
  get(key: string): Promise<T | undefined>
  /** Lee y borra en una sola operación: dos `take` concurrentes no devuelven el mismo valor. */
  take(key: string): Promise<T | undefined>
}

export interface OAuthStore {
  clients: {
    get(id: string): Promise<OAuthClientInformationFull | undefined>
    put(client: OAuthClientInformationFull): Promise<void>
  }
  pending: SingleUseCollection<PendingAuthorization>
  codes: SingleUseCollection<AuthorizationCodeEntry>
  tokens: SingleUseCollection<TokenEntry>
}

class MemoryCollection<T> implements SingleUseCollection<T> {
  readonly map = new Map<string, T>()
  async put(key: string, value: T) { this.map.set(key, structuredClone(value)) }
  async get(key: string) { const v = this.map.get(key); return v === undefined ? undefined : structuredClone(v) }
  async take(key: string) {
    const v = this.map.get(key)
    this.map.delete(key)
    return v
  }
}

/** Store en memoria, para tests y desarrollo. */
export class MemoryOAuthStore implements OAuthStore {
  private readonly clientMap = new Map<string, OAuthClientInformationFull>()
  readonly pending = new MemoryCollection<PendingAuthorization>()
  readonly codes = new MemoryCollection<AuthorizationCodeEntry>()
  readonly tokens = new MemoryCollection<TokenEntry>()
  readonly clients = {
    get: async (id: string) => {
      const c = this.clientMap.get(id)
      return c === undefined ? undefined : structuredClone(c)
    },
    put: async (client: OAuthClientInformationFull) => { this.clientMap.set(client.client_id, structuredClone(client)) }
  }

  /** Todo lo guardado (claves y valores) serializado; útil en tests. */
  snapshot(): string {
    const all = [this.clientMap, this.pending.map, this.codes.map, this.tokens.map].map(m => [...m.entries()])
    return JSON.stringify(all)
  }
}

/** Quita los `undefined`, que Firestore rechaza. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

class FirestoreCollection<T extends { expiresAt: number }> implements SingleUseCollection<T> {
  constructor(private readonly db: Firestore, private readonly name: string) {}

  async put(key: string, value: T) {
    // expireAt (Timestamp) permite configurar una política TTL de Firestore para limpiar vencidos
    await this.db.collection(this.name).doc(key).set({ ...plain(value), expireAt: Timestamp.fromMillis(value.expiresAt) })
  }

  async get(key: string) {
    const snap = await this.db.collection(this.name).doc(key).get()
    return snap.exists ? this.strip(snap.data()!) : undefined
  }

  async take(key: string) {
    const ref = this.db.collection(this.name).doc(key)
    return this.db.runTransaction(async tx => {
      const snap = await tx.get(ref)
      if (!snap.exists) return undefined
      tx.delete(ref)
      return this.strip(snap.data()!)
    })
  }

  private strip(data: DocumentData): T {
    const { expireAt: _expireAt, ...rest } = data
    return rest as T
  }
}

/** Store en Firestore (Admin SDK). Requiere la app de firebase-admin ya inicializada. */
export class FirestoreOAuthStore implements OAuthStore {
  readonly pending: SingleUseCollection<PendingAuthorization>
  readonly codes: SingleUseCollection<AuthorizationCodeEntry>
  readonly tokens: SingleUseCollection<TokenEntry>
  readonly clients: OAuthStore['clients']

  constructor(db: Firestore = getFirestore()) {
    this.pending = new FirestoreCollection(db, 'mcp_oauth_pending')
    this.codes = new FirestoreCollection(db, 'mcp_oauth_codes')
    this.tokens = new FirestoreCollection(db, 'mcp_oauth_tokens')
    const clients = db.collection('mcp_oauth_clients')
    this.clients = {
      async get(id) {
        const snap = await clients.doc(id).get()
        return snap.exists ? (snap.data() as OAuthClientInformationFull) : undefined
      },
      async put(client) { await clients.doc(client.client_id).set(plain(client)) }
    }
  }
}
