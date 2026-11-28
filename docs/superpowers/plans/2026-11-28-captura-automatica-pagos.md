# Captura automática de pagos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capturar en Android las notificaciones de pago de Nu, Nequi y los SMS de Bancoomeva, convertirlas en pendientes en Firestore y dejar que el usuario los confirme, edite o descarte desde `/pendientes`, con un aviso diario a las 21:00.

**Architecture:** Un plugin Capacitor propio en Java filtra notificaciones y guarda el texto crudo en una cola local. Al abrir la app, `usePendingTransactions` vacía la cola, la interpreta con parsers puros en `packages/core/src/capture/` y escribe `pending_transactions` mediante un servicio de core. Confirmar crea la transacción con `createTransaction`, recuerda la categoría del comercio y marca el recurrente asociado.

**Tech Stack:** Nuxt 3 + Vue 3 (`<script setup lang="ts">`), Capacitor 8, Java (Android, minSdk 24 / target 36), Firebase 12 (Firestore), vitest 5.

**Spec:** `docs/superpowers/specs/2026-11-28-captura-automatica-pagos-design.md`

## Global Constraints

- Solo Android (`apps/mobile`) + `packages/core`. No tocar `apps/web`.
- No usar `READ_SMS`. No escuchar Google Pay / Wallet.
- Notificaciones que no pasan el filtro nativo: no se guardan ni se registran en logs.
- Solo egresos (`type: 'expense'`). Montos enteros COP.
- Aviso a las 21:00 hora local, como máximo uno por día, solo si hay pendientes. Texto: `Tienes N pagos por confirmar` (`Tienes 1 pago por confirmar` si N = 1).
- Colecciones nuevas: `pending_transactions` y `merchant_categories`.
- Core: imports explícitos y relativos; servicios devuelven `ApiResponse<T>` (`{ data, error, loading }`) como los existentes. Ningún componente o composable llama a Firestore directamente.
- Paquetes Android filtrados (verificar en el dispositivo en la Tarea 8): Nu `com.nu.production`, Nequi `com.nequi.MobileApp`, SMS `com.google.android.apps.messaging` y `com.samsung.android.messaging`. Las apps de SMS solo pasan si el texto contiene `Bancoomeva`. La misma lista vive en Java (`PaymentNotificationListener`) y en TS (`CAPTURE_SOURCES`); mantenerlas iguales.
- Fechas de pendientes en `YYYY-MM-DD` local (`formatDateToString`), nunca `toISOString()`.

## Review Focus

1. **Monto con coma de miles sin decimales** (`$12,400`): se lee como 12.400, no como 12 → test en la Tarea 1.
2. **Pago a las 23:30 hora local**: queda con la fecha de ese día, no con la del día siguiente (UTC) → test en la Tarea 1.
3. **Volver a vaciar la cola después de un `ackQueue` fallido**: no crea pendientes duplicados → test de idempotencia (`setDoc` con el id de la captura) en la Tarea 3.
4. **Falla `createTransaction` al confirmar**: el pendiente sigue ahí y no se marca el recurrente → test en la Tarea 3.
5. **Mismo comercio en otra sucursal** (`TIENDA D1 TUNJA CR 6` vs `TIENDA D1 TUNJA CR 10`): comparten la categoría recordada → test en la Tarea 2.

---

### Task 0: Emulador de Firestore para desarrollo

Objetivo: probar todo (web dev y APK de depuración) sin tocar la base real. Auth sigue siendo la real (Google Sign-In nativo); solo Firestore apunta al emulador, que acepta los tokens reales sin validar la firma.

**Files:**
- Modify: `packages/core/src/services/firebase.ts`
- Modify: `apps/mobile/plugins/firebase.client.ts`, `apps/mobile/nuxt.config.ts` (`runtimeConfig.public.firestoreEmulatorHost: process.env.NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST`), `apps/mobile/.env.example`
- Modify: `apps/mobile/capacitor.config.ts`
- Create: `emulator/firebase.json`, `emulator/firestore.emulator.rules`, `scripts/seed-emulator.mjs` (en `emulator/` para que un `firebase deploy` desde la raíz no encuentre config; `scripts/emulators.mjs` pasa `--config emulator/firebase.json`)
- Modify: `package.json` raíz (scripts), `.gitignore` (`.emulator-data`)
- Test: `packages/core/src/services/firebase.test.ts`

**Interfaces:**
- Produces: `configureFirebase(options: FirebaseOptions, dev?: { firestoreEmulatorHost?: string }): void`. `firestoreEmulatorHost` tiene la forma `"host:puerto"`. Si viene, `getFirestoreInstance` llama `connectFirestoreEmulator(db, host, Number(port))` una sola vez, justo después de `getFirestore`.

- [ ] **Step 1: Failing test**: con `firebase/firestore` y `firebase/app` en mock y `window` definido (`vi.stubGlobal('window', {})`): `configureFirebase(opts, { firestoreEmulatorHost: '192.168.1.20:8080' })` y luego llamar dos veces a `getFirestoreInstance()` → `connectFirestoreEmulator` se llama una vez con `(db, '192.168.1.20', 8080)`. Sin `dev`, no se llama. (Reiniciar módulos entre tests con `vi.resetModules()` porque el singleton es de módulo.)
- [ ] **Step 2:** `npm test -w packages/core -- firebase` → FAIL.
- [ ] **Step 3: Implement** el cambio en `firebase.ts`. En el plugin de Nuxt, pasar `{ firestoreEmulatorHost: config.firestoreEmulatorHost || undefined }` y, si viene, `console.warn('[cofinance] Firestore → emulador', host)` para que sea evidente.
- [ ] **Step 4: Emulator config**
  - `emulator/firebase.json`: `{ "firestore": { "rules": "firestore.emulator.rules" }, "emulators": { "firestore": { "host": "0.0.0.0", "port": 8080 }, "ui": { "enabled": true, "port": 4000 }, "singleProjectMode": true } }`
  - `emulator/firestore.emulator.rules`: comentario inicial `// SOLO EMULADOR. No desplegar.` + `allow read, write: if request.auth != null;` para todos los documentos. No crear `.firebaserc`: así `firebase deploy` falla sin `--project` y no puede pisar las reglas reales por accidente.
  - Scripts en la raíz: `"emulators": "node scripts/emulators.mjs"` y `"emulators:seed": "node scripts/seed-emulator.mjs"`. `scripts/emulators.mjs` lee `NUXT_PUBLIC_FIREBASE_PROJECT_ID` de `apps/mobile/.env`, crea `.emulator-data` si no existe y ejecuta `npx -y firebase-tools@14 emulators:start --only firestore --project <id> --import ./.emulator-data --export-on-exit`. Agregarlo a la lista de Files.
  - `scripts/seed-emulator.mjs`: sin dependencias. Usa `fetch` contra `http://localhost:8080/v1/projects/<id>/databases/(default)/documents/<col>?documentId=<id>` con `Authorization: Bearer owner` (omite las reglas en el emulador). Crea: categorías `Mercado`, `Transporte`, `Comida` (`budget`, `userId: 'seed'`, `createdAt`), tarjetas `{ bank: 'Nu' }` y `{ bank: 'Bancoomeva' }`, y el recurrente `Gopass` en `Transporte`. Es idempotente porque usa ids fijos.
  - `.env.example`: documentar `NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST=` (vacío = base real; `localhost:8080` para `npm run dev`; `<IP-LAN-del-Mac>:8080` para el APK en el celular).
- [ ] **Step 5: APK contra el emulador**: en `capacitor.config.ts`, si `process.env.NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST` tiene valor, agregar `android: { allowMixedContent: true }` y `server: { cleartext: true }`. El WebView sirve en https y el emulador en http, así que esto evita que el WebView bloquee la conexión. Sin la variable, la config queda igual que hoy.
- [ ] **Step 6: Verify**: `npm test -w packages/core && npm run typecheck -w packages/core`. Luego `npm run emulators` en segundo plano, `npm run emulators:seed` y comprobar con `curl -s http://localhost:8080/v1/projects/<id>/databases/(default)/documents/categories -H 'Authorization: Bearer owner'`, que debe listar las 3 categorías. Detener el emulador.
- [ ] **Step 7: Commit**: `git commit -m "chore: firestore emulator for local development"`

---

### Task 1: Parsers de notificaciones (core)

**Files:**
- Create: `packages/core/src/capture/types.ts`, `packages/core/src/capture/amount.ts`, `packages/core/src/capture/parsers.ts`
- Create: `packages/core/src/capture/index.ts` (re-exporta los tres)
- Modify: `packages/core/src/index.ts` (agregar `export * from './capture'`)
- Test: `packages/core/src/capture/amount.test.ts`, `packages/core/src/capture/parsers.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // types.ts
  export interface CapturedNotification { id: string; packageName: string; title: string; text: string; postTime: number }
  export type CaptureSource = 'nu' | 'nequi' | 'bancoomeva' | 'unknown'
  export interface ParsedPayment {
    source: CaptureSource
    kind: 'purchase' | 'transfer'
    amount: number | null
    description: string
    date: string                       // YYYY-MM-DD
    paymentMethod?: PaymentMethod      // de '../types'
  }
  // amount.ts
  export function parseAmount(raw: string): number | null
  // parsers.ts
  export const CAPTURE_SOURCES: Record<string, Exclude<CaptureSource, 'unknown'> | 'sms'>
  export function parseCapture(n: CapturedNotification): ParsedPayment
  ```

- [ ] **Step 1: Write failing tests**

`amount.test.ts`:
```ts
it.each([
  ['$2.950,00', 2950], ['$7.000,00', 7000], ['$12,400.00', 12400],
  ['$1.000', 1000], ['$12,400', 12400], ['$225.916,00', 225916], ['$1.234.567,50', 1234568],
])('parseAmount(%s) = %d', (raw, expected) => expect(parseAmount(raw)).toBe(expected))
it('sin dígitos devuelve null', () => expect(parseAmount('$')).toBeNull())
```

`parsers.test.ts`, con `const t = new Date(2026, 10, 22, 23, 30).getTime()` y un helper `n(packageName, title, text, postTime = t)`:
- `nu compra`: `n('com.nu.production','Compra aprobada por $2.950,00','Tu compra en TIENDA D1 TUNJA CR 6 por $2.950,00 con tu tarjeta terminada en 8164 ha sido aprobada.')` → `{ source:'nu', kind:'purchase', amount:2950, description:'TIENDA D1 TUNJA CR 6', date:'2026-11-22', paymentMethod:'credit_card' }`
- `nu envío`: `n('com.nu.production','Enviaste $7.000,00','Le enviaste a ANA** YIB*** VEG*** BUS***** en su cuenta de Daviplata.')` → `{ source:'nu', kind:'transfer', amount:7000, description:'ANA** YIB*** VEG*** BUS***** (Daviplata)', paymentMethod:'debit_card' }`
- `nequi`: `n('com.nequi.MobileApp','Envío de plata exitoso','Te contamos que el envío de plata por $1.000 fue exitoso. Puedes revisar en tus movimientos')` → `{ source:'nequi', kind:'transfer', amount:1000, description:'Envío de plata', paymentMethod:'debit_card' }`
- `bancoomeva usa fecha del texto`: `n('com.google.android.apps.messaging','3009109898','Bancoomeva informa compra recurrente con T.Credito Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3', new Date(2026,10,25).getTime())` → `{ source:'bancoomeva', kind:'purchase', amount:12400, description:'GOPASS', date:'2026-11-22', paymentMethod:'credit_card' }`
- `bancoomeva débito`: el mismo texto con `T.Debito` → `paymentMethod:'debit_card'`
- `fecha local de postTime a las 23:30` → `date:'2026-11-22'` (cubierto por `nu compra`; dejar una aserción explícita)
- `texto irreconocible con monto`: `n('com.nu.production','Hola','Algo raro de $5.000')` → `{ source:'nu', kind:'purchase', amount:5000, description:'Hola' }` (sin paymentMethod)
- `texto irreconocible sin monto` → `amount:null`, `description` = título o, si está vacío, los primeros 60 caracteres del texto

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w packages/core -- capture`
Expected: FAIL (`Cannot find module './amount'`)

- [ ] **Step 3: Implement `parseAmount`**

Algoritmo: tomar el primer token `\$\s?[\d.,]+`, quitar `$` y espacios. Si termina en `[.,]\d{2}$`, esos dos dígitos son decimales y se separan. Quitar todos los `.` y `,` restantes. `Math.round(entero + decimales/100)`. Si no hay dígitos, `null`.

- [ ] **Step 4: Implement `parseCapture`**

`CAPTURE_SOURCES = { 'com.nu.production':'nu', 'com.nequi.MobileApp':'nequi', 'com.google.android.apps.messaging':'sms', 'com.samsung.android.messaging':'sms' }`. Con `sms`, el origen es `bancoomeva` si el texto lo contiene; si no, `unknown`. Buscar sobre `title + '\n' + text`. Regex por origen (insensibles a mayúsculas):
- Nu compra: `/Tu compra en (.+?) por (\$[\d.,]+)/`
- Nu envío: `/Le enviaste a (.+?) en su cuenta de (.+?)\./`, con el monto tomado del primer `$` de título+texto
- Nequi: `/env[ií]o de plata por (\$[\d.,]+)/`
- Bancoomeva: `/con T\.?\s?(Cr[eé]dito|D[eé]bito).*? el (\d{4})\/(\d{2})\/(\d{2}).*? en (.+?) por (\$[\d.,]+)/`

Fecha por defecto: `formatDateToString(new Date(postTime))` (importado de `../types`). Si no aplica ninguna regex, usar el respaldo descrito en los tests.

- [ ] **Step 5: Run tests**

Run: `npm test -w packages/core && npm run typecheck -w packages/core`
Expected: todo PASS, typecheck sin errores.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/capture packages/core/src/index.ts
git commit -m "feat(core): parse bank payment notifications"
```

---

### Task 2: Enriquecer pendientes (core)

**Files:**
- Create: `packages/core/src/types/pending-transaction.ts` (exportar desde `packages/core/src/types/index.ts`)
- Create: `packages/core/src/capture/enrich.ts` (exportar desde `capture/index.ts`)
- Test: `packages/core/src/capture/enrich.test.ts`

**Interfaces:**
- Consumes: `CapturedNotification`, `ParsedPayment`, `parseCapture` (Tarea 1); `CreditCard`, `RecurringExpense`, `PaymentMethod` de `../types`.
- Produces:
  ```ts
  export interface PendingTransaction {
    id: string; source: CaptureSource; rawText: string
    amount: number | null; description: string; date: string
    paymentMethod?: PaymentMethod; creditCardId?: string; creditCardBank?: string
    merchantKey?: string
    suggestedCategoryId?: string; suggestedCategoryName?: string
    recurringExpenseId?: string; recurringExpenseName?: string
    capturedAt: number
  }
  export interface MerchantCategory { categoryId: string; categoryName: string; updatedAt: number }
  export interface EnrichContext { cards: CreditCard[]; recurring: RecurringExpense[]; merchantCategories: Record<string, MerchantCategory> }
  export function normalizeMerchant(name: string): string
  export function buildPendingTransaction(n: CapturedNotification, ctx: EnrichContext): PendingTransaction
  ```

- [ ] **Step 1: Write failing tests**

- `normalizeMerchant('TIENDA D1 TUNJA CR 6') === normalizeMerchant('Tienda  D1 Tunja CR 10') === 'tienda d1 tunja cr'`
- `normalizeMerchant('Éxito / Calle 10') === 'exito - calle'` (sin tildes, `/` → `-`, número final eliminado)
- Compra Nu con `cards: [{ id:'c1', bank:'NU Colombia' }]` → `creditCardId:'c1', creditCardBank:'NU Colombia', merchantKey:'tienda d1 tunja cr'`
- Compra Nu sin tarjeta de ese banco → sin `creditCardId`
- Débito (Nequi) con tarjetas cargadas → sin `creditCardId` y sin `merchantKey` (transferencia)
- `merchantCategories['tienda d1 tunja cr'] = { categoryId:'k1', categoryName:'Mercado' }` → `suggestedCategoryId:'k1'` también para `TIENDA D1 TUNJA CR 10`
- Bancoomeva GOPASS con `recurring: [{ id:'r1', name:'Gopass', categoryId:'k2', categoryName:'Transporte' }]` → `recurringExpenseId:'r1', recurringExpenseName:'Gopass', suggestedCategoryId:'k2'`
- Si hay memoria de comercio y también recurrente, gana la memoria
- `id` = `n.id`; `rawText` = `title + '\n' + text`; `capturedAt` = `postTime`
- El objeto resultante no tiene claves con valor `undefined` (Firestore las rechaza): `expect(Object.values(p)).not.toContain(undefined)`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w packages/core -- enrich`
Expected: FAIL

- [ ] **Step 3: Implement `normalizeMerchant` and `buildPendingTransaction`**

Normalizar: `NFD` + quitar diacríticos, minúsculas, `/` → `-`, colapsar espacios, quitar `\s+\d+$` repetidamente y `trim`. Tarjeta: solo si `paymentMethod === 'credit_card'` y existe una tarjeta cuyo `normalizeMerchant(bank)` contenga el origen como palabra completa (`\bnu\b`, `\bbancoomeva\b`). `merchantKey` solo para `kind === 'purchase'` con descripción no vacía. Recurrente: el primero cuyo nombre normalizado contenga, o esté contenido en, `merchantKey`.

- [ ] **Step 4: Run tests**

Run: `npm test -w packages/core && npm run typecheck -w packages/core`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/capture packages/core/src/types
git commit -m "feat(core): enrich captured payments into pending transactions"
```

---

### Task 3: Servicios de pendientes y memoria de comercios (core)

**Files:**
- Modify: `packages/core/src/services/firebase.ts` (`COLLECTIONS.PENDING_TRANSACTIONS = 'pending_transactions'`, `COLLECTIONS.MERCHANT_CATEGORIES = 'merchant_categories'`)
- Create: `packages/core/src/services/pending-transactions.service.ts`
- Modify: `packages/core/src/services/index.ts` (`export * from './pending-transactions.service'`)
- Test: `packages/core/src/services/pending-transactions.service.test.ts`

**Interfaces:**
- Consumes: `PendingTransaction`, `MerchantCategory` (Tarea 2); `createTransaction`, `updateRecurringExpense`, `extractMonthFromDate`.
- Produces:
  ```ts
  export const createPendingTransactions: (items: PendingTransaction[]) => Promise<ApiResponse<string[]>>  // ids guardados
  export const getPendingTransactions: () => Promise<ApiResponse<PendingTransaction[]>>                   // orden date desc, capturedAt desc
  export const deletePendingTransaction: (id: string) => Promise<ApiResponse<boolean>>
  export const getMerchantCategories: () => Promise<ApiResponse<Record<string, MerchantCategory>>>
  export const confirmPendingTransaction: (pending: PendingTransaction, input: TransactionInput) => Promise<ApiResponse<string>>  // id de la transacción
  ```

- [ ] **Step 1: Write failing tests**

Hacer mock de `firebase/firestore` (`doc`, `setDoc`, `getDocs`, `deleteDoc`, `collection`, `query`, `orderBy`), de `./firebase` (`useFirestoreDb: () => ({})`, `COLLECTIONS` real), de `./transactions.service` y de `./recurring-expenses.service`, siguiendo el estilo de `card-payments.service.test.ts`.
- `createPendingTransactions usa el id de la captura`: dos items → `setDoc` llamado con `doc(_, 'pending_transactions', item.id)` cada uno; llamarlo dos veces con los mismos items no usa `addDoc`
- `confirm crea la transacción con month derivado`: `createTransaction` recibe `{ ...input, month: '2026-11' }` para `date: '2026-11-22'`
- `confirm recuerda la categoría del comercio`: con `merchantKey:'gopass'` y `input.categoryId:'k2'` → `setDoc` en `merchant_categories/gopass` con `{ categoryId:'k2', categoryName, updatedAt }`
- `confirm marca el recurrente`: con `recurringExpenseId:'r1'`, `amount` final 12400 → `updateRecurringExpense('r1', { lastPaidAt: expect.any(Number), lastPaidAmount: 12400 })`
- `confirm borra el pendiente al final`: `deleteDoc` en `pending_transactions/<id>`
- `si createTransaction falla`: devuelve `error`, y no se llama `deleteDoc`, `updateRecurringExpense` ni `setDoc`
- `si falla la memoria o el recurrente`: la confirmación igual devuelve el id y borra el pendiente (la transacción ya existe; se registra con `console.error`)

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w packages/core -- pending-transactions`
Expected: FAIL

- [ ] **Step 3: Implement the service**

Orden en `confirmPendingTransaction`: `createTransaction` → (si `merchantKey` y `input.categoryId`) `setDoc` de la memoria → (si `recurringExpenseId`) `updateRecurringExpense` → `deleteDoc` del pendiente. `getPendingTransactions` ordena por `capturedAt desc` en Firestore y por `date desc` en memoria, sin índice compuesto nuevo.

- [ ] **Step 4: Run tests**

Run: `npm test -w packages/core && npm run typecheck -w packages/core`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services
git commit -m "feat(core): pending transactions and merchant category services"
```

---

### Task 4: Plugin nativo de captura (Android)

**Files:**
- Create: `apps/mobile/android/app/src/main/java/com/cofinance/app/capture/CaptureQueue.java`
- Create: `apps/mobile/android/app/src/main/java/com/cofinance/app/capture/PaymentNotificationListener.java`
- Create: `apps/mobile/android/app/src/main/java/com/cofinance/app/capture/PaymentCapturePlugin.java`
- Modify: `apps/mobile/android/app/src/main/java/com/cofinance/app/MainActivity.java` (`registerPlugin(PaymentCapturePlugin.class)` en `onCreate`, antes de `super.onCreate`)
- Modify: `apps/mobile/android/app/src/main/AndroidManifest.xml`

**Interfaces:**
- Produces: plugin Capacitor `PaymentCapture` con:
  - `isPermissionGranted() → { granted: boolean }`, mediante `NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(pkg)`
  - `openPermissionSettings() → void`, con `Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS`
  - `drainQueue() → { items: CapturedNotification[] }`, sin borrar nada
  - `ackQueue({ ids: string[] }) → void`, que borra esos ids
  - `simulateCapture({ packageName, title, text }) → { queued: boolean }`: **solo si `BuildConfig.DEBUG`** (en release rechaza con `"no disponible"`). Pasa por el mismo filtro que una notificación real, con `postTime = System.currentTimeMillis()`. Sirve para probar sin pagos reales desde Chrome DevTools (`chrome://inspect`): `Capacitor.Plugins.PaymentCapture.simulateCapture({...})`
  - `CaptureQueue` (estático, `synchronized`, SharedPreferences `payment_capture`, clave `queue`, JSONArray): `add(ctx, JSONObject)`, `list(ctx)`, `remove(ctx, Set<String>)`, `size(ctx)`

- [ ] **Step 1: Manifest**

Dentro de `<application>`:
```xml
<service android:name=".capture.PaymentNotificationListener"
    android:label="@string/app_name"
    android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
    android:exported="true">
  <intent-filter><action android:name="android.service.notification.NotificationListenerService" /></intent-filter>
</service>
```

- [ ] **Step 2: Implement `PaymentNotificationListener.onNotificationPosted`**

Extraer la lógica a un método estático `static boolean handle(Context ctx, String packageName, String title, String text, long postTime)`, que reutiliza `simulateCapture`. Ignorar los resúmenes de grupo (`FLAG_GROUP_SUMMARY`) y los paquetes fuera de la lista de Global Constraints. En las apps de SMS, ignorar si el texto no contiene `Bancoomeva` (sin distinguir mayúsculas). Texto: `EXTRA_BIG_TEXT` con respaldo en `EXTRA_TEXT`; título: `EXTRA_TITLE`. Ignorar si el texto no contiene `\$\s?\d`. Saltar si ya hay en la cola un item con el mismo `packageName|title|text` y `postTime` menos de 120 000 ms anterior (Android republica las notificaciones actualizadas). `id` = SHA-256 hexadecimal de `packageName|title|text|postTime`. Sin `Log` del contenido.

- [ ] **Step 3: Implement `CaptureQueue` and `PaymentCapturePlugin`**

- [ ] **Step 4: Build**

Run: `npm run generate && cd apps/mobile && npx cap sync android && cd android && ./gradlew assembleDebug`
Expected: `BUILD SUCCESSFUL`

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/android/app/src/main
git commit -m "feat(android): notification listener plugin for payment capture"
```

---

### Task 5: Aviso diario (Android)

**Files:**
- Create: `apps/mobile/android/app/src/main/java/com/cofinance/app/capture/ReminderScheduler.java`
- Create: `apps/mobile/android/app/src/main/java/com/cofinance/app/capture/DailyReminderReceiver.java`
- Modify: `PaymentNotificationListener.java` (llamar `ReminderScheduler.schedule(ctx)` tras encolar), `PaymentCapturePlugin.java`, `MainActivity.java`, `AndroidManifest.xml`

**Interfaces:**
- Consumes: `CaptureQueue.size` (Tarea 4).
- Produces, agregados al plugin:
  - `setPendingCount({ count: number }) → void`: guarda `pendingCount` en prefs y llama `ReminderScheduler.schedule`
  - `requestNotificationPermission() → { granted: boolean }`: `POST_NOTIFICATIONS` en API 33+, `true` en versiones anteriores
  - `consumeLaunchTarget() → { target: string | null }`: lee y borra `launchTarget` de prefs
- `ReminderScheduler.schedule(Context)`: `AlarmManager.setAndAllowWhileIdle(RTC_WAKEUP, próximas 21:00 locales, PendingIntent broadcast inmutable a DailyReminderReceiver, requestCode 2100)`. Si ya pasaron las 21:00, programar para mañana.

- [ ] **Step 1: Manifest**

`<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />` y `<receiver android:name=".capture.DailyReminderReceiver" android:exported="false" />`.

- [ ] **Step 2: Implement `DailyReminderReceiver.onReceive`**

`count = CaptureQueue.size + pendingCount`. Si `count > 0` y `lastReminderDate != hoy`: crear el canal `pending_reminder` (importancia por defecto) y publicar la notificación con título `Pagos por confirmar` y el texto de Global Constraints. `contentIntent` → `MainActivity` con el extra `launchTarget = "pendientes"`, `FLAG_ACTIVITY_SINGLE_TOP`. Guardar `lastReminderDate = hoy`. Si `count > 0`, volver a programar para mañana.

- [ ] **Step 3: MainActivity**

En `onCreate` y `onNewIntent`, si el intent trae `launchTarget`, guardarlo en prefs `payment_capture`.

- [ ] **Step 4: Build**

Run: `cd apps/mobile/android && ./gradlew assembleDebug`
Expected: `BUILD SUCCESSFUL`

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/android/app/src/main
git commit -m "feat(android): daily reminder for pending payments"
```

---

### Task 6: Sincronización en la app (mobile)

**Files:**
- Create: `apps/mobile/utils/paymentCapture.ts`
- Create: `apps/mobile/composables/usePendingTransactions.ts` (exportar en `composables/index.ts`)
- Modify: `apps/mobile/app.vue`

**Interfaces:**
- Consumes: el plugin `PaymentCapture` (Tareas 4 y 5); `buildPendingTransaction`, `createPendingTransactions`, `getPendingTransactions`, `deletePendingTransaction`, `confirmPendingTransaction`, `getMerchantCategories`, `getCreditCards`, `getRecurringExpenses` de `@cofinance/core`.
- Produces:
  ```ts
  // utils/paymentCapture.ts
  export const paymentCapture = registerPlugin<PaymentCapturePlugin>('PaymentCapture')
  export const isCaptureAvailable = () => Capacitor.getPlatform() === 'android'
  // composables/usePendingTransactions.ts (estado a nivel de módulo, compartido como `user` en useAuth)
  export const usePendingTransactions = () => ({
    pending: Ref<PendingTransaction[]>, count: ComputedRef<number>, loading: Ref<boolean>, error: Ref<string | null>,
    available: boolean, permissionGranted: Ref<boolean>,
    checkPermission(): Promise<void>, enable(): Promise<void>,   // enable = openPermissionSettings + requestNotificationPermission
    sync(): Promise<void>, fetchPending(): Promise<void>,
    confirm(p: PendingTransaction, input: TransactionInput): Promise<boolean>,
    discard(id: string): Promise<boolean>,
  })
  ```

- [ ] **Step 1: Implement `sync()`**

Sin `available` o sin `user`, no hace nada. Si ya hay un `sync` en curso, devolver esa misma promesa. Pasos: `drainQueue` → si hay items, cargar en paralelo tarjetas, recurrentes y memoria de comercios → `buildPendingTransaction` por item → `createPendingTransactions` → `ackQueue` solo con los ids que devolvió → `fetchPending` → `setPendingCount(count)`. Si algo falla, poner `error` y no hacer `ack`.

- [ ] **Step 2: Implement `confirm` / `discard`**

Después de cada uno, quitar el item de `pending` y llamar `setPendingCount`. `confirm` debe llamar también `refreshSummary()` de `useSummary`.

- [ ] **Step 3: Hook into `app.vue`**

`watch` sobre `user` (inmediato): al haber usuario → `checkPermission()` + `sync()` y luego `consumeLaunchTarget()`; si devuelve `'pendientes'`, `navigateTo('/pendientes')`. Repetir lo mismo en `document` `visibilitychange` cuando la app vuelve a quedar visible. Así no se agrega `@capacitor/app`.

- [ ] **Step 4: Type-check**

Run: `cd apps/mobile && npx vue-tsc --noEmit`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/utils/paymentCapture.ts apps/mobile/composables apps/mobile/app.vue
git commit -m "feat(mobile): sync captured payments into pending transactions"
```

---

### Task 7: Bandeja «Por confirmar» (mobile)

**Files:**
- Create: `apps/mobile/pages/pendientes.vue`
- Create: `apps/mobile/pages/modules/PendingTransactionItem.vue`, `apps/mobile/pages/modules/CapturePermissionCard.vue`
- Create: `apps/mobile/utils/movementToTransaction.ts`
- Modify: `apps/mobile/pages/registrar.vue` (usar el helper en lugar del `body` inline)
- Modify: `apps/mobile/pages/modules/CreateMovementForm.type.ts` (`MovementFormValue.value: number | null`)
- Modify: `apps/mobile/pages/index.vue` (franja de pendientes antes del botón «Registrar Movimiento»)

**Interfaces:**
- Consumes: `usePendingTransactions` (Tarea 6); `CreateMovementForm` con `initialValue` + `lockType`; `BottomSheet`.
- Produces: `movementToTransaction(payload: MovementPayload, user: { uid: string; displayName: string | null } | null, dateFormat: 'iso' | 'key'): TransactionInput`. `registrar.vue` usa `'iso'` para conservar su comportamiento actual; los pendientes usan `'key'` (`payload.dateKey`).

- [ ] **Step 1: Extraer el helper y refactorizar `registrar.vue`** sin cambiar su comportamiento (mismos campos condicionales, sin claves `undefined`).

- [ ] **Step 2: `PendingTransactionItem.vue`**

Props: `pending: PendingTransaction`. Emits: `confirm`, `edit`, `discard`. Muestra descripción, `formatCurrency(amount)` o «Monto sin leer», fecha, «Crédito · {creditCardBank}» o «Débito», y la categoría sugerida o «Sin categoría». Si hay recurrente: `Coincide con tu recurrente {recurringExpenseName}`. Si `amount` es null, mostrar `rawText` en texto pequeño. **Confirmar** solo si hay `suggestedCategoryId` y `amount`.

- [ ] **Step 3: `CapturePermissionCard.vue`**

Texto: «Cofinance lee solo las notificaciones de pago de Nu, Nequi y los SMS de Bancoomeva. Las demás se ignoran y no se guardan.» Botón «Activar» → `enable()`.

- [ ] **Step 4: `pendientes.vue`**

Usa `AppShell` con el encabezado «Por confirmar» y un botón de volver, como en `registrar.vue`. Sin plataforma Android: «Disponible solo en la app de Android». Sin permiso: `CapturePermissionCard`. Lista vacía: «No tienes pagos por confirmar». Confirmar directo: arma un `TransactionInput` desde el pendiente (`type:'expense'`, `categoryId`/`categoryName` sugeridos, `date` = `pending.date`) y llama `confirm`. Editar: `BottomSheet` con `CreateMovementForm` (`initialValue` desde el pendiente, `lockType`), y al guardar `movementToTransaction(payload, user, 'key')` → `confirm`. Descartar: llama `discard`, sin diálogo. Toasts: «Pago confirmado» / «Pago descartado» / error.

- [ ] **Step 5: Franja en `index.vue`**

`NuxtLink` a `/pendientes`, solo si `count > 0`: «{count} pagos por confirmar» (o «1 pago por confirmar»), con estilo neutro (`bg-surface-container`), sin rojo ni globo.

- [ ] **Step 6: Verify**

Run: `cd apps/mobile && npx vue-tsc --noEmit && cd ../.. && npm run generate`
Expected: sin errores, el sitio se genera.

- [ ] **Step 7: Commit**

```bash
git add apps/mobile/pages apps/mobile/utils
git commit -m "feat(mobile): pending payments inbox"
```

---

### Task 8: Verificación en el dispositivo

Requiere el celular del usuario. Primero todo contra el emulador (Tarea 0); la base real solo se toca en el paso 7.

- [ ] **Step 1:** `npm run emulators` + `npm run emulators:seed`. Poner en `apps/mobile/.env` `NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST=<IP-LAN-del-Mac>:8080`, con el celular en la misma red. `ALLOW_EMULATOR=1 npm run android:build` (sin esa variable el build se niega mientras el host del emulador esté definido), instalar y activar el permiso desde `/pendientes`. La consola debe mostrar el aviso `Firestore → emulador` y la app la etiqueta `EMULADOR`. Requiere Node ≥ 22.3 (`process.getBuiltinModule`, usado por `capacitor.config.ts` para leer el `.env`).
- [ ] **Step 1b:** Desde `chrome://inspect`, llamar `simulateCapture` con los cuatro ejemplos del spec (Nu compra, **Nu envío —monto solo en el título `Enviaste $7.000,00`—**, Nequi, SMS Bancoomeva con `com.google.android.apps.messaging`), un SMS sin «Bancoomeva» y un paquete no permitido (estos dos deben devolver `queued: false`). Repetir el mismo `simulateCapture` antes de 2 minutos: `queued: false` (dedupe). Volver a la app y revisar los pendientes en la UI del emulador (`http://localhost:4000`).
- [ ] **Step 2:** Confirmar los nombres de paquete. Si una notificación real no aparece, agregar temporalmente un `Log.d` que registre **solo** `sbn.getPackageName()`, corregir la lista en Java y en `CAPTURE_SOURCES`, y quitar el log.
- [ ] **Step 3:** Hacer un pago real o recibir una notificación por cada origen (Nu compra, Nu envío, Nequi, SMS Bancoomeva). Abrir la app y comprobar los pendientes y sus campos.
- [ ] **Step 4:** Confirmar uno, editar otro y descartar otro. Verificar el historial, el resumen, el recurrente GOPASS marcado como pagado (con la fecha del pago, no la de confirmación) y la categoría sugerida en el siguiente pago del mismo comercio.
- [ ] **Step 4b:** Vigilar re-publicaciones: tras confirmar un pago real, si el banco vuelve a publicar la misma notificación (p. ej. al actualizarla) no debe aparecer un pendiente duplicado dentro de los 2 minutos. Anotar si aparecen duplicados más tarde (la ventana no se amplía a propósito: dos compras idénticas legítimas no deben perderse).
- [ ] **Step 5:** Para probar el aviso, cambiar temporalmente la hora de `ReminderScheduler` a unos minutos adelante. Comprobar que aparece con pendientes, que no aparece sin ellos y que al tocarlo abre `/pendientes`. Restaurar las 21:00.
- [ ] **Step 6:** Pasar a la base real: el usuario agrega en la consola de Firebase las reglas de producción para `pending_transactions` y `merchant_categories`, con el mismo alcance que `transactions`. Los pendientes guardan `capturedBy` (uid) y la app los lee con `where('capturedBy', '==', uid)` (sin índice compuesto); las reglas pueden exigir `resource.data.capturedBy == request.auth.uid`. Vaciar `NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST` (en `apps/mobile/.env` y en el entorno) y recompilar con `npm run android:build` antes del uso diario —el build se niega si sigue definido—; comprobar que no aparece la etiqueta `EMULADOR` y, con un pago real, que el pendiente llega.
- [ ] **Step 7:** Subir la versión en `apps/mobile/package.json` y en `android/app/build.gradle` (`versionName`/`versionCode`). Hacer el commit.
