# MCP de análisis financiero: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear `apps/mcp`, un servidor MCP remoto de solo lectura que Claude usa como connector para analizar las finanzas del hogar, con OAuth (login de Google y lista de correos) y desplegable en Cloud Run.

**Architecture:** El servidor HTTP (Express + `@modelcontextprotocol/sdk`, Streamable HTTP) registra 7 tools de lectura. Cada tool se divide en un **loader** (llama a los services de `@cofinance/core`) y un **builder puro** (arma la respuesta y tiene tests). Firestore se lee con el SDK cliente autenticado como `mcp-reader` (custom token del Admin SDK). El OAuth se implementa con un `OAuthServerProvider` propio sobre el router de auth del SDK, que delega el login a Google y guarda su estado en Firestore mediante el Admin SDK.

**Tech Stack:** Node 24, TypeScript, `@modelcontextprotocol/sdk` 1.x, Express 5, zod, `firebase` 12 (cliente), `firebase-admin` 14, `google-auth-library`, vitest 5, esbuild, Docker o Cloud Run.

**Spec:** `docs/superpowers/specs/2026-12-14-mcp-analisis-design.md`

## Global Constraints

- Solo lectura: no se registra ninguna tool que llame a `create*`, `update*`, `delete*`, `archive*`, `confirm*` ni `sync*`/`recalculate*` del core.
- Montos en COP enteros, tal como vienen de Firestore. No se convierten ni redondean.
- Neto = `remaining` del periodo actual + total de bolsillos − recurrentes pendientes (excepto aportes a bolsillos). La deuda de tarjetas y el cupo **nunca** entran en `cashNow` ni en `net`.
- Tarjeta o bolsillo sin configurar → saldo `null` y `configured: false`, nunca 0.
- Zona horaria `America/Bogota`. El servidor no arranca con otra `TZ`.
- `MCP_DEV_NO_AUTH=1` junto con `NODE_ENV=production` → el servidor se niega a arrancar.
- La lista de correos (`ALLOWED_EMAILS`, separada por comas) se compara sin distinguir mayúsculas y exige `email_verified`.
- Colecciones OAuth con prefijo `mcp_oauth_`, escritas solo con el Admin SDK. Los tokens se guardan como hash SHA-256, nunca en claro.
- Mobile y web no cambian de comportamiento. Los tests existentes del core siguen pasando.
- Los periodos se leen con la misma consulta que la app: `getTransactions({ dateFrom: range.startDate, dateTo: range.endDate })`, con `range = getBillingPeriodRangeFromKey(key)`.

## Review Focus

- **Hora del servidor en UTC**: de noche en Colombia el día UTC ya es el siguiente y el periodo cambiaría. Se espera que el periodo y el `today` coincidan con la app. Lo fija el test de `TZ` en la Task 2, y los builders reciben `today` explícito.
- **Recurrente variable nunca pagado** (`fixedAmount: null`, sin `lastPaidAmount`): no debe sumarse como 0 en silencio. Se espera `amount: null`, `estimated: true` y `committedHasUnknownAmounts: true`. Test en la Task 3.
- **Bolsillo archivado que aún tiene saldo**: el dinero sigue existiendo. Se espera que entre en `pocketsTotal`, marcado `archived: true`. Test en la Task 3.
- **Correo autorizado escrito con otras mayúsculas o sin verificar**: `Hugo@Gmail.com` debe entrar y un correo no verificado no. Test en la Task 7.
- **`list_transactions` sobre un rango enorme**: se espera recorte a `limit` (máximo 500) con `truncated: true`, sin respuestas gigantes. Test en la Task 5.

---

### Task 1: Core utilizable en Node + cupo de tarjetas

**Files:**
- Modify: `packages/core/src/services/firebase.ts` (guardas `typeof window` en `initializeFirebase`, `getFirestoreInstance`, `getAuthInstance`; firma de `configureFirebase`)
- Modify: `packages/core/src/types/credit-card.ts`
- Test: `packages/core/src/services/firebase.test.ts`

**Interfaces:**
- Produces: `configureFirebase(options: FirebaseOptions, dev?: { firestoreEmulatorHost?: string; emulatorMockUserId?: string }): void`. Con `emulatorMockUserId`, `connectFirestoreEmulator(db, host, port, { mockUserToken: { sub: emulatorMockUserId } })`; sin él, la llamada no cambia (3 argumentos).
- Produces: `CreditCard.creditLimit?: number` (entero COP, cupo total; se llena desde la consola de Firebase).

- [ ] **Step 1: Escribir los tests que fallan** en `firebase.test.ts`:

```ts
it('inicializa Firestore sin window (Node)', async () => {
  vi.unstubAllGlobals()
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts)
  expect(getFirestoreInstance()).toEqual({ kind: 'db' })
})

it('pasa mockUserToken al emulador cuando se indica', async () => {
  const { connectFirestoreEmulator } = await import('firebase/firestore')
  const { configureFirebase, getFirestoreInstance } = await import('./firebase')
  configureFirebase(opts, { firestoreEmulatorHost: 'localhost:8080', emulatorMockUserId: 'mcp-reader' })
  const db = getFirestoreInstance()
  expect(connectFirestoreEmulator).toHaveBeenCalledWith(db, 'localhost', 8080, { mockUserToken: { sub: 'mcp-reader' } })
})
```

- [ ] **Step 2: Correr y ver que fallan.** `npm test -w packages/core -- firebase`. Se espera FAIL: el primero devuelve `null` y el segundo recibe 3 argumentos. El test existente `conecta al emulador una sola vez…` sigue pasando.
- [ ] **Step 3: Implementar.** Quitar las tres guardas `typeof window === 'undefined'` (ambas apps tienen `ssr: false`, así que nada depende de ellas), aceptar `emulatorMockUserId` y añadir `creditLimit?: number` con su comentario JSDoc a `CreditCard`.
- [ ] **Step 4: Verificar.** `npm test -w packages/core && npm run typecheck -w packages/core`. Se espera que todo PASE.
- [ ] **Step 5: Commit.** `git commit -m "feat(core): allow Firebase init in Node and add creditLimit to cards"`

---

### Task 2: Esqueleto de `apps/mcp` y configuración

**Files:**
- Create: `apps/mcp/package.json` (nombre `@cofinance/mcp`, `type: module`; scripts `dev` = `tsx watch src/main.ts`, `build` = `node build.mjs`, `start` = `node dist/main.js`, `test` = `vitest run`, `typecheck` = `tsc --noEmit`)
- Create: `apps/mcp/tsconfig.json` (como el del core, pero `lib: ["ES2022"]` y `types: ["node"]`)
- Create: `apps/mcp/vitest.config.ts` (`test.env.TZ = 'America/Bogota'`, `include: ['src/**/*.test.ts']`)
- Create: `apps/mcp/.env.example`
- Create: `apps/mcp/src/config.ts`
- Modify: `package.json` raíz (scripts `dev:mcp`, `build:mcp`, `test:mcp`)
- Test: `apps/mcp/src/config.test.ts`

Dependencias (`npm install -w apps/mcp …` desde la raíz): `@cofinance/core@*`, `@modelcontextprotocol/sdk`, `express@^5`, `zod` (la versión que el SDK declare como peer), `firebase@^12.12.1`, `firebase-admin`, `google-auth-library`. Dev: `tsx`, `esbuild`, `vitest@^5.0.5`, `typescript`, `@types/express`, `@types/node`, `supertest`, `@types/supertest`.

**Interfaces:**
- Produces: `loadConfig(env: NodeJS.ProcessEnv): Config`, que lanza `Error` con mensaje legible si la configuración es inválida.

```ts
export interface Config {
  port: number                    // PORT, por defecto 8787 (Cloud Run inyecta PORT; 8080 lo usa el emulador)
  publicBaseUrl: URL              // PUBLIC_BASE_URL (obligatorio salvo con devNoAuth)
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string } // FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, FIREBASE_APP_ID
  firestoreEmulatorHost?: string  // FIRESTORE_EMULATOR_HOST_CLIENT (ej. localhost:8080)
  devNoAuth: boolean              // MCP_DEV_NO_AUTH === '1'
  allowedEmails: string[]         // ALLOWED_EMAILS, en minúsculas y sin espacios
  google?: { clientId: string; clientSecret: string } // GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, obligatorios sin devNoAuth
  tokenSecret?: string            // MCP_TOKEN_SECRET (≥32 chars), obligatorio sin devNoAuth
}
```

- [ ] **Step 1: Escribir los tests que fallan** en `config.test.ts`. Usar un `base` válido de producción y variarlo en cada caso:
  - `lanza si MCP_DEV_NO_AUTH=1 y NODE_ENV=production` → `toThrow(/MCP_DEV_NO_AUTH/)`
  - `lanza si TZ no es America/Bogota` → `toThrow(/America\/Bogota/)`
  - `normaliza ALLOWED_EMAILS` → `' Hugo@Gmail.com, b@x.co '` da `['hugo@gmail.com','b@x.co']`
  - `lanza sin ALLOWED_EMAILS cuando hay auth` → `toThrow(/ALLOWED_EMAILS/)`
  - `con devNoAuth no exige google ni tokenSecret` → no lanza
  - `lanza si MCP_TOKEN_SECRET tiene menos de 32 caracteres`
- [ ] **Step 2: Correr y ver que fallan.** `npm test -w apps/mcp`. Se espera FAIL porque `loadConfig` no existe.
- [ ] **Step 3: Implementar `loadConfig`** en `src/config.ts`. Lee `env.TZ` del objeto recibido, no de `process.env`.
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp && npm run typecheck -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): scaffold apps/mcp with config validation"`

---

### Task 3: Snapshot de liquidez (builder + loader)

**Files:**
- Create: `apps/mcp/src/analysis/types.ts`
- Create: `apps/mcp/src/analysis/liquidity.ts`
- Create: `apps/mcp/src/analysis/cards.ts` (estado de tarjetas, también lo usa la Task 5)
- Create: `apps/mcp/src/data/loaders.ts`
- Test: `apps/mcp/src/analysis/liquidity.test.ts`, `apps/mcp/src/analysis/cards.test.ts`, `apps/mcp/src/data/loaders.test.ts`

**Interfaces:**
- Produces (en `types.ts`):

```ts
export interface PeriodInfo { key: string; label: string; startDate: string; endDate: string }
export interface PocketStatus { id: string; name: string; bank: string | null; configured: boolean; archived: boolean; balance: number | null }
export interface CardStatus {
  id: string; bank: string; configured: boolean
  debt: number | null              // computeCardBalance
  openingBalance: number | null    // deuda previa al seguimiento, se reporta aparte
  creditLimit: number | null
  availableCredit: number | null   // creditLimit − debt, null si falta alguno
  utilizationPct: number | null    // debt / creditLimit × 100
  statementDay: number | null; paymentDay: number | null
}
export interface PendingRecurring { id: string; name: string; categoryName: string; amount: number | null; estimated: boolean; paymentMethod: 'credit_card' | 'debit_card' | null; creditCardBank: string | null }
export interface LiquiditySnapshot {
  period: PeriodInfo
  remaining: number
  pockets: PocketStatus[]; pocketsTotal: number
  pendingRecurring: PendingRecurring[]             // sin aportes a bolsillos
  pendingSavingContributions: PendingRecurring[]   // informativo
  committed: number; committedHasUnknownAmounts: boolean
  cashNow: number; net: number
  cards: CardStatus[]; cardDebtTotal: number       // informativo, fuera del neto
  unavailable: string[]                            // piezas que no se pudieron leer: 'pockets' | 'cards'
  notes: string[]                                  // textos fijos para Claude (ver Step 3)
}
```

- Produces: `buildCardStatus(card: CreditCard, debt: number | null): CardStatus`
- Produces: `buildLiquiditySnapshot(input: { period: PeriodInfo; periodTransactions: Transaction[]; categories: Category[]; pocketBalances: Record<string, number> | null; cards: CardStatus[] | null; recurring: RecurringExpense[] }): LiquiditySnapshot`
- Produces (en `loaders.ts`, todas lanzan `Error(service.error)` si el service devuelve error):
  - `periodInfo(key: string): PeriodInfo` (rango con `getBillingPeriodRangeFromKey`, etiqueta con `formatBillingPeriodLabel`)
  - `loadPeriodTransactions(key: string): Promise<Transaction[]>` (la consulta fijada en Global Constraints)
  - `loadCategories(): Promise<Category[]>`, `loadRecurring(): Promise<RecurringExpense[]>`
  - `loadPocketBalances(categories: Category[], today: string): Promise<Record<string, number>>`
  - `loadCardStatuses(today: string): Promise<CardStatus[]>` (`getCreditCards` + `getCardTrackingTransactions` + `computeCardBalance` por tarjeta configurada)
  - `today(): string` (= `cardToday()` del core)

- [ ] **Step 1: Escribir los tests que fallan.**

`cards.test.ts`:
  - tarjeta con `creditLimit: 5_000_000` y deuda `1_500_000` → `availableCredit: 3_500_000`, `utilizationPct: 30`
  - tarjeta sin `creditLimit` → `creditLimit`, `availableCredit` y `utilizationPct` son `null`
  - tarjeta sin configurar (sin `openingBalance`) → `configured: false`, `debt: null`

`liquidity.test.ts`, con fixtures: categoría «Mercado» (normal), «Ahorro» (`isSaving`, bolsillo configurado), «Viejo» (`isSaving`, configurado, `archivedAt` presente). Periodo con ingreso 4.000.000, gasto 1.000.000 en Mercado y aporte 500.000 a Ahorro (`remaining` 2.500.000). `pocketBalances` `{ ahorro: 2_000_000, viejo: 300_000 }`. Tarjeta con deuda 800.000.
  - `net = remaining + bolsillos − pendientes y la deuda de tarjeta no resta`: recurrente fijo «Arriendo» 1.200.000 sin pagar → `cashNow` 4.800.000, `committed` 1.200.000, `net` 3.600.000, `cardDebtTotal` 800.000
  - `bolsillo archivado con saldo suma y se marca`: el pocket `viejo` tiene `archived: true` y `pocketsTotal` 2.300.000
  - `recurrente de aporte a bolsillo va aparte`: recurrente en categoría Ahorro sin pagar → aparece en `pendingSavingContributions`, no en `pendingRecurring`, y no cambia `committed`
  - `recurrente pagado en el periodo no cuenta`: `lastPaidAt` dentro del periodo → excluido
  - `variable con último pago se estima`: `fixedAmount: null`, `lastPaidAmount: 90_000` → `amount: 90_000`, `estimated: true`, suma a `committed`
  - `variable nunca pagado no suma 0 en silencio`: `fixedAmount: null` sin `lastPaidAmount` → `amount: null`, `committedHasUnknownAmounts: true`
  - `piezas no disponibles`: `pocketBalances: null` y `cards: null` → `unavailable` contiene `'pockets'` y `'cards'`, y `pocketsTotal` 0

`loaders.test.ts` (con `vi.mock('@cofinance/core', …)` parcial):
  - `loadPeriodTransactions('2026-11')` llama a `getTransactions` con `{ dateFrom: '2026-11-24', dateTo: '2026-12-23' }`
  - un loader lanza con el mensaje del service cuando `error` no es null

- [ ] **Step 2: Correr y ver que fallan.** `npm test -w apps/mcp`. Se espera FAIL porque los módulos no existen.
- [ ] **Step 3: Implementar.** `remaining` sale de `computePeriodTotals(periodTransactions, categories).remaining`. Un recurrente está pendiente si `!isPaidInPeriod(e, period.key)`. Es aporte a bolsillo si su `categoryId` es una categoría con `isSaving`. `amount = fixedAmount ?? lastPaidAmount ?? null` y `estimated = fixedAmount == null`. Los bolsillos son las categorías con `isSaving` (todas, también las archivadas). `balance` y `configured` salen de `isPocketConfigured`. `notes` lleva siempre estos dos textos exactos:
  - `"La deuda de tarjetas ya está descontada del restante (las compras con crédito cuentan como gasto al registrarse); se informa aparte y no se resta del neto."`
  - `"El saldo inicial de cada tarjeta (openingBalance) es deuda previa al seguimiento que nunca pasó por el restante."`
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): liquidity snapshot builder and core loaders"`

---

### Task 4: Resumen de periodo y tendencias

**Files:**
- Create: `apps/mcp/src/analysis/period.ts`
- Test: `apps/mcp/src/analysis/period.test.ts`

**Interfaces:**
- Consumes: `PeriodInfo` y los loaders de la Task 3.
- Produces:

```ts
export interface CategoryLine { categoryId: string; name: string; isSaving: boolean; spent: number; budget: number | null; percentUsed: number | null }
export interface PeriodSummary { period: PeriodInfo; income: number; spent: number; saved: number; fromPockets: number; remaining: number; byCategory: CategoryLine[] }
export function buildPeriodSummary(period: PeriodInfo, txs: Transaction[], categories: Category[]): PeriodSummary

export interface SpendingTrends {
  periods: Array<{ period: PeriodInfo; income: number; spent: number; saved: number; remaining: number }>  // del más antiguo al más reciente, solo periodos cerrados
  averages: { income: number; spent: number; saved: number; monthlyCushion: number }                     // monthlyCushion = income − (spent + saved), promedios redondeados a entero
  categoryChanges: CategoryComparisonRow[]                                                                // último cerrado vs anterior, de buildCategoryComparison
}
export function buildSpendingTrends(closed: Array<{ period: PeriodInfo; txs: Transaction[] }>, categories: Category[]): SpendingTrends
```

- [ ] **Step 1: Escribir los tests que fallan.**
  - `buildPeriodSummary`: `budget: 0` → `budget: null` y `percentUsed: null`. Presupuesto 400.000 con gasto 300.000 → `percentUsed: 75`. `byCategory` ordenado por `spent` de mayor a menor.
  - `buildSpendingTrends` con 3 periodos (ingresos 3M/4M/5M, gastado 2M/2M/2M, apartado 0/500k/1M) → `averages` `{ income: 4_000_000, spent: 2_000_000, saved: 500_000, monthlyCushion: 1_500_000 }`, y `periods` en orden cronológico.
  - `buildSpendingTrends` con 1 periodo → `categoryChanges` con `previous: 0` y `change: null`.
  - `buildSpendingTrends([])` → promedios en 0, sin lanzar.
- [ ] **Step 2: Correr y ver que fallan.** `npm test -w apps/mcp -- period`. Se espera FAIL.
- [ ] **Step 3: Implementar.** Se basa en `computePeriodTotals` y `buildCategoryComparison` del core. «Periodos cerrados» se resuelve en la tool (Task 6), no aquí: `getRecentBillingPeriodKeys(n + 1).slice(1)`, invertido para orden cronológico.
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): period summary and spending trends builders"`

---

### Task 5: Movimientos y catálogos

**Files:**
- Create: `apps/mcp/src/analysis/listing.ts`
- Test: `apps/mcp/src/analysis/listing.test.ts`

**Interfaces:**
- Consumes: `CardStatus` y `PocketStatus` (Task 3).
- Produces:

```ts
export interface TransactionQuery { type?: 'expense' | 'income' | 'card_payment' | 'saving'; categoryId?: string; creditCardId?: string; limit: number }
export function selectTransactions(txs: Transaction[], q: TransactionQuery, categories: Category[]): { transactions: TransactionOut[]; total: number; truncated: boolean }
// TransactionOut: id, date, description, amount, type ('expense' por defecto), categoryId, categoryName, paymentMethod, creditCardBank, sourcePocketName, username. Sin campos internos (createdAt, category, userId)
export function buildCategoryList(categories: Category[], includeArchived: boolean): Array<{ id: string; name: string; budget: number | null; isSaving: boolean; isPocket: boolean; archived: boolean }>
export function buildRecurringList(recurring: RecurringExpense[], periodKey: string): Array<{ id: string; name: string; categoryName: string; amount: number | null; variable: boolean; paymentMethod: string | null; creditCardBank: string | null; paidThisPeriod: boolean }>
```

- [ ] **Step 1: Escribir los tests que fallan.**
  - `selectTransactions` con 600 movimientos y `limit: 500` → 500 devueltos, `total: 600`, `truncated: true`
  - `type: 'saving'` → solo egresos en categorías `isSaving`. Para el resto de filtros, mismo criterio que `filterHistory` del core, que se reutiliza mapeando la consulta a `HistoryFilters` (`creditCardId` → `payment: { kind: 'card', creditCardId }`).
  - `TransactionOut` no tiene `userId` ni `createdAt`
  - `buildCategoryList(cats, false)` excluye las que tienen `archivedAt`
  - `buildRecurringList`: `paidThisPeriod` refleja `isPaidInPeriod`
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): transaction and catalog listing builders"`

---

### Task 6: Servidor MCP con las 7 tools (sin auth todavía)

**Files:**
- Create: `apps/mcp/src/tools/register.ts`
- Create: `apps/mcp/src/app.ts`
- Create: `apps/mcp/src/firebase.ts`
- Create: `apps/mcp/src/main.ts`
- Test: `apps/mcp/src/tools/register.test.ts`, `apps/mcp/src/firebase.test.ts`

**Interfaces:**
- Consumes: los loaders (Task 3) y los builders (Tasks 3–5), `Config` (Task 2).
- Produces: `registerTools(server: McpServer, deps: ToolDeps): void`, donde `ToolDeps` es el objeto de loaders de la Task 3 (se inyecta para poder testear).
- Produces: `createApp(config: Config, deps: { tools: ToolDeps; auth?: AuthWiring }): express.Express`. `AuthWiring` se define en la Task 7. Sin `auth` (solo válido con `devNoAuth`), `/mcp` queda abierto.
- Produces: `startFirebaseSession(config: Config): Promise<void>`. Llama a `configureFirebase`. Con emulador, usa `{ firestoreEmulatorHost, emulatorMockUserId: 'mcp-reader' }` y no hace login. Sin emulador, `firebase-admin` `initializeApp()` (credenciales por defecto), luego `getAuth().createCustomToken('mcp-reader', { role: 'mcp-reader' })` y `signInWithCustomToken(useFirebaseAuth()!, token)`.

Tools (nombre → entrada zod → salida): `get_liquidity_snapshot` (sin entrada), `get_period_summary` (`periodKey?: /^\d{4}-\d{2}$/`), `get_spending_trends` (`periods: int 1..24, default 6`), `list_transactions` (`periodKey?`, `dateFrom?`, `dateTo?` con formato `YYYY-MM-DD`, `type?`, `categoryId?`, `creditCardId?`, `limit: int 1..500, default 100`; si no hay periodo ni fechas, se usa el periodo actual), `list_categories` (`includeArchived: boolean, default false`), `list_recurring_expenses`, `list_cards_and_pockets`. Todas con `annotations: { readOnlyHint: true }`. Devuelven `structuredContent` más un `content` de texto con el JSON. Cada descripción dice en una frase qué responde la tool. La de `get_liquidity_snapshot` incluye la fórmula del neto y el aviso de que el cupo de crédito no es dinero disponible.

Errores: si un loader lanza, la tool devuelve `{ isError: true, content: [{ type: 'text', text: 'No se pudo leer <qué>: <mensaje>' }] }`. Excepción: en `get_liquidity_snapshot`, una falla de bolsillos o tarjetas se pasa como `null` al builder, que la marca en `unavailable`.

Transporte: Streamable HTTP sin estado (`sessionIdGenerator: undefined`), con un `McpServer` y un transporte nuevos por request en `POST /mcp`. `GET` y `DELETE /mcp` responden 405. `GET /healthz` → 200.

- [ ] **Step 1: Escribir los tests que fallan.** En `register.test.ts`, conectar un `Client` del SDK al servidor con `InMemoryTransport.createLinkedPair()` y `deps` falsos.
  - `expone exactamente las 7 tools de lectura`: los nombres de `listTools()` en orden alfabético son iguales a la lista de arriba, y todas tienen `annotations.readOnlyHint === true`
  - `get_liquidity_snapshot devuelve el neto`: con `deps` que devuelven los fixtures de la Task 3, `structuredContent.net === 3_600_000`
  - `get_liquidity_snapshot tolera falla de bolsillos`: `loadPocketBalances` lanza → `isError` es falso y `unavailable` incluye `'pockets'`
  - `list_transactions rechaza limit 501`: la llamada devuelve error de validación
  - `una falla de lectura devuelve isError`: `loadCategories` lanza en `list_categories` → `isError: true`

  En `firebase.test.ts`, con mocks de `firebase/auth`, `firebase-admin/app`, `firebase-admin/auth` y `@cofinance/core`:
  - con emulador no se llama a `createCustomToken` y `configureFirebase` recibe `emulatorMockUserId: 'mcp-reader'`
  - sin emulador se llama a `createCustomToken('mcp-reader', { role: 'mcp-reader' })` y luego a `signInWithCustomToken`
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar** `register.ts`, `firebase.ts` y `app.ts`. `main.ts` hace `loadConfig(process.env)` → `startFirebaseSession` → `createApp` → `listen`. Si `loadConfig` lanza, escribe el mensaje y sale con código 1.
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp && npm run typecheck -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Probar a mano contra el emulador.** En una terminal, `npm run emulators` y `npm run emulators:seed`. En otra, `.env` con `MCP_DEV_NO_AUTH=1`, `TZ=America/Bogota` y `FIRESTORE_EMULATOR_HOST_CLIENT=localhost:8080`, y luego `npm run dev:mcp`. Después, `npx @modelcontextprotocol/inspector` apuntando a `http://localhost:8787/mcp`. Se espera ver las 7 tools y que `get_liquidity_snapshot` devuelva datos del seed.
- [ ] **Step 6: Commit.** `git commit -m "feat(mcp): MCP server with read-only analysis tools"`

---

### Task 7: OAuth con Google y lista de correos

**Files:**
- Create: `apps/mcp/src/auth/allowlist.ts`
- Create: `apps/mcp/src/auth/store.ts` (interfaz + `MemoryOAuthStore` + `FirestoreOAuthStore`)
- Create: `apps/mcp/src/auth/provider.ts`
- Create: `apps/mcp/src/auth/google.ts`
- Create: `apps/mcp/src/auth/wiring.ts`
- Modify: `apps/mcp/src/app.ts`, `apps/mcp/src/main.ts`
- Test: `apps/mcp/src/auth/allowlist.test.ts`, `apps/mcp/src/auth/provider.test.ts`, `apps/mcp/src/app.test.ts`

**Interfaces:**
- Produces: `isAllowed(claims: { email?: string; email_verified?: boolean }, allowed: string[]): boolean`
- Produces: `interface OAuthStore`, con `clients` (`get(id)`, `put(client)`), `pending` (estado de una autorización en curso, clave = `state` enviado a Google, TTL 10 min), `codes` (código de autorización, TTL 5 min, un solo uso) y `tokens` (por hash SHA-256: `{ kind: 'access' | 'refresh'; clientId; email; scopes; expiresAt }`; access 1 h, refresh 30 días). `FirestoreOAuthStore` usa las colecciones `mcp_oauth_clients`, `mcp_oauth_pending`, `mcp_oauth_codes` y `mcp_oauth_tokens` mediante `firebase-admin/firestore`.
- Produces: `class CofinanceOAuthProvider implements OAuthServerProvider` (de `@modelcontextprotocol/sdk/server/auth/provider.js`). Recibe `{ store: OAuthStore; google: GoogleLogin; config: Config }`.
  - `authorize(client, params, res)` guarda un pendiente (clientId, redirectUri, codeChallenge, state del cliente, scopes) y redirige a `google.authUrl(pendingId)`.
  - `exchangeAuthorizationCode` / `exchangeRefreshToken` emiten tokens aleatorios de 32 bytes en base64url y guardan su hash. El refresh rota: se invalida el anterior.
  - `verifyAccessToken(token)` devuelve `AuthInfo` con `extra: { email }`. Lanza `InvalidTokenError` si el token no existe, venció o el correo ya no está en `ALLOWED_EMAILS`.
- Produces: `interface GoogleLogin { authUrl(state: string): string; verify(code: string): Promise<{ email?: string; email_verified?: boolean }> }`, implementada en `google.ts` con `OAuth2Client` de `google-auth-library` (scopes `openid email`, redirect `${PUBLIC_BASE_URL}/oauth/google/callback`, verificación del ID token con `audience = clientId`).
- Produces: `createAuthWiring(config: Config, store: OAuthStore, google: GoogleLogin): AuthWiring`, donde `AuthWiring = { router: express.Router; bearer: express.RequestHandler }`. El `router` combina `mcpAuthRouter({ provider, issuerUrl: publicBaseUrl, resourceServerUrl: new URL('/mcp', publicBaseUrl) })` con `GET /oauth/google/callback`. El callback toma el pendiente por `state`, verifica con Google, aplica `isAllowed`, emite un código y redirige a `redirectUri?code=…&state=…`. Si el correo no está autorizado, responde 403 con una página de texto simple, «Este correo no tiene acceso», sin emitir código. `bearer` = `requireBearerAuth({ verifier: provider, resourceMetadataUrl })`.
- `createApp` monta `auth.router` y protege `POST /mcp` con `auth.bearer` cuando hay `auth`. `main.ts` construye la auth salvo con `devNoAuth`.

- [ ] **Step 1: Escribir los tests que fallan.**
  - `allowlist.test.ts`: `Hugo@Gmail.com` verificado con `['hugo@gmail.com']` → true. Con `email_verified: false` → false. Sin `email` → false. Correo fuera de la lista → false.
  - `provider.test.ts` (con `MemoryOAuthStore` y un `GoogleLogin` falso):
    - `código de un solo uso`: el segundo `exchangeAuthorizationCode` con el mismo código lanza
    - `access token vencido se rechaza` (con `vi.setSystemTime` pasada 1 h)
    - `correo quitado de la lista invalida el token`: se emite con `allowedEmails: ['a@x.co']` y se verifica con `[]` → lanza
    - `el store guarda hashes`: ningún valor guardado es igual al token emitido
    - `refresh rota`: el refresh viejo lanza tras usarse
  - `app.test.ts` (supertest):
    - `POST /mcp sin token → 401` con cabecera `WWW-Authenticate` que contiene `resource_metadata`
    - `GET /.well-known/oauth-authorization-server → 200` con `authorization_endpoint` bajo `PUBLIC_BASE_URL`
    - `callback con correo no autorizado → 403 y sin redirect`
- [ ] **Step 2: Correr y ver que fallan.**
- [ ] **Step 3: Implementar** allowlist, store, provider, google y wiring, y conectarlos en `app.ts` y `main.ts`.
- [ ] **Step 4: Verificar.** `npm test -w apps/mcp && npm run typecheck -w apps/mcp`. Se espera PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): OAuth with Google sign-in and email allowlist"`

---

### Task 8: Build, Docker, despliegue y documentación

**Files:**
- Create: `apps/mcp/build.mjs` (esbuild: entrada `src/main.ts`, `platform: 'node'`, `format: 'esm'`, `bundle: true`, salida `dist/main.js`; `packages: 'external'` excepto `@cofinance/core`, que se empaqueta porque se publica como TS sin compilar)
- Create: `apps/mcp/Dockerfile` (multi-stage desde la raíz del monorepo: `npm ci`, luego `npm run build -w apps/mcp`, luego una imagen `node:24-slim` con `apps/mcp/dist` y las dependencias de producción; `ENV TZ=America/Bogota NODE_ENV=production`; `CMD ["node","apps/mcp/dist/main.js"]`)
- Create: `apps/mcp/.dockerignore` (o en la raíz): `node_modules`, `**/.output`, `**/.nuxt`, `apps/mobile/android`, `.emulator-data`
- Create: `apps/mcp/README.md`
- Modify: `CLAUDE.md` (sección Monorepo y comandos: `apps/mcp`, `dev:mcp`, `build:mcp`, `test:mcp`)

- [ ] **Step 1: Build local.** `npm run build:mcp`, luego `node apps/mcp/dist/main.js` con `MCP_DEV_NO_AUTH=1`. Se espera que arranque y que `curl localhost:$PORT/healthz` responda 200. Con `NODE_ENV=production MCP_DEV_NO_AUTH=1` debe salir con código 1 y un mensaje que mencione `MCP_DEV_NO_AUTH`.
- [ ] **Step 2: Imagen.** `docker build -f apps/mcp/Dockerfile -t cofinance-mcp .`. Se espera que el build termine. Si Docker no está instalado, reportarlo y seguir con el Step 3.
- [ ] **Step 3: Escribir el README** con:
  1. Variables de entorno (tabla con las de `Config`).
  2. Desarrollo local con emulador + Inspector (lo de la Task 6, Step 5).
  3. Prerrequisitos en GCP: cliente OAuth web de Google con redirect `${PUBLIC_BASE_URL}/oauth/google/callback`; secretos `GOOGLE_CLIENT_SECRET` y `MCP_TOKEN_SECRET` en Secret Manager; a la cuenta de servicio de Cloud Run, el rol **Service Account Token Creator** sobre sí misma (para `createCustomToken`) y **Cloud Datastore User** (para las colecciones OAuth).
  4. El comando `gcloud run deploy` con `--set-env-vars` y `--set-secrets`.
  5. Las reglas de Firestore: confirmar que permiten leer a `request.auth.uid == 'mcp-reader'`, y el paso posterior recomendado (negar escrituras al claim `role == 'mcp-reader'`).
  6. Cómo agregar el connector en claude.ai (Configuración → Connectors → Agregar connector personalizado → URL `${PUBLIC_BASE_URL}/mcp`).
  7. Cómo llenar `creditLimit` en la consola de Firebase.
- [ ] **Step 4: Verificación completa.** `npm test -w packages/core && npm test -w apps/mcp && npm run typecheck -w packages/core && npm run typecheck -w apps/mcp`. Se espera que todo PASE. Además, `npm run generate` (mobile) debe terminar, para confirmar que el cambio del core no rompió el build de la app.
- [ ] **Step 5: Commit.** `git commit -m "feat(mcp): build, Dockerfile and deployment docs"`

El despliegue real en Cloud Run y la prueba con el connector en claude.ai los hace el usuario siguiendo el README. Ningún agente despliega ni toca la consola de GCP o Firebase.
