# Bolsillos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir las categorías de ahorro en bolsillos: cada uno tiene saldo acumulado, un egreso con débito puede pagarse desde un bolsillo sin bajar el restante del mes, y el resumen del inicio móvil se rediseña (opción C) e incorpora una slide «Bolsillos».

**Architecture:** Todo el cálculo vive en `packages/core`: el saldo del bolsillo en `pockets/balance.ts`, los totales del periodo con `fromPockets`, el filtro de historial y los helpers de edición y de configuración. El móvil solo registra (selector «Sale de») y muestra (resumen y slide). La web configura los bolsillos (en el panel de categorías) y muestra el KPI, el filtro y la edición. No hay migración: un egreso sin `sourcePocketId` salió de Disponible.

**Tech Stack:** TypeScript, Vue 3 `<script setup>`, Nuxt 3 (SSR desactivado), Firestore, Tailwind, Vitest (`packages/core`, `apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-14-bolsillos-design.md`

## Global Constraints

- Bolsillo = `Category` con `isSaving: true`. No se crea ninguna colección nueva.
- Campos nuevos: `Category.openingBalance?`, `Category.trackingStartDate?` (`YYYY-MM-DD`) y `Category.bank?`; `Transaction.sourcePocketId?` y `Transaction.sourcePocketName?`.
- `sourcePocketId` solo va en egresos con `paymentMethod: 'debit_card'`. Si falta, el egreso salió de Disponible. Los datos existentes no se migran.
- Firestore rechaza campos `undefined`: los opcionales se omiten, nunca se envían como `undefined`.
- `remaining = income − spent − saved + fromPockets`. Los gastos desde un bolsillo siguen sumando en `spent` y en `spentByCategory`.
- La configuración de bolsillos es solo web. El móvil no configura nada; su aviso es exactamente «Configura tus bolsillos desde Categorías en la web».
- Textos del resumen, exactos: «Libre para gastar», «Gastado de disponible», «Apartado», «Por pagar», «Libre», «+ Pagado con bolsillos», «Gastaste en total». Textos de la slide: «Bolsillos», «Total en bolsillos», «Sin configurar». Etiqueta del selector: «Sale de», con la opción por defecto «Disponible».
- Colores: libre `#0F172A`, por pagar `#920028`, gastado `#64748B`, apartado `#059669` (`COLORS` en `apps/mobile/pages/index.vue`).
- Un saldo negativo se permite y se muestra en rojo (`text-error` en el móvil); nunca se bloquea el gasto.
- Los `.vue` siempre usan `<script setup lang="ts">`. En `packages/core` los imports son explícitos y relativos.

## Review Focus

1. **Gasto registrado hoy desde el móvil:** `registrar.vue` guarda `date` como ISO completo (`2026-12-14T05:00:00.000Z`) y aun así debe contar en el saldo de hoy. Se compara `tx.date.slice(0, 10)`, nunca la cadena cruda (test en la Tarea 1).
2. **Egreso con `sourcePocketId` cuya categoría es de ahorro** (datos editados a mano o un traspaso entre bolsillos): no es un gasto desde bolsillo. No suma en `fromPockets`, y en el saldo solo cuenta como aporte a su categoría (test en la Tarea 2).
3. **Bolsillo archivado con retiros pasados:** sus gastos siguen sumando en `fromPockets` del periodo, pero el bolsillo no aparece en el selector ni en la slide (test en la Tarea 2; el filtrado en las Tareas 6 y 8).
4. **Editar un gasto desde bolsillo a crédito:** se deben borrar `sourcePocketId` y `sourcePocketName` del documento (test en la Tarea 3).
5. **Periodo con ingresos 0, o con egresos mayores que los ingresos:** la barra del resumen no se desborda ni divide por 0. Se recorta en el orden gastado → apartado → por pagar → libre, como el anillo actual (`computeSummaryBar`, test en la Tarea 2).

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `packages/core/src/types/category.ts`, `types/transaction.ts` | Campos nuevos. `RemovableTransactionField` suma `'sourcePocketId' \| 'sourcePocketName'` |
| `packages/core/src/pockets/balance.ts` (nuevo) + `.test.ts` | Bolsillo configurado, saldo y bolsillos elegibles |
| `packages/core/src/analytics/period.ts` + test | `fromPockets` en `PeriodTotals`; `computeSummaryBar` |
| `packages/core/src/analytics/history.ts` + test | Filtro por bolsillo |
| `packages/core/src/editing/transaction-edit.ts` + test | Editar el bolsillo de origen |
| `packages/core/src/editing/category-form.ts` + test | Formulario de configuración del bolsillo |
| `packages/core/src/services/pockets.service.ts` (nuevo) | Cargar los movimientos para calcular los saldos |
| `apps/mobile/pages/modules/CreateMovementForm.*`, `utils/movementToTransaction.ts` | Selector «Sale de» |
| `apps/mobile/composables/usePockets.ts` (nuevo) | Bolsillos y saldos en el móvil |
| `apps/mobile/composables/useSummary.ts`, `pages/index.vue` | Resumen rediseñado y slide nueva |
| `apps/mobile/components/summary/PocketBalances.vue` (nuevo) | Slide «Bolsillos» |
| `apps/web/components/categories/CategoryPanel.vue`, `composables/useCategoriesAdmin.ts` | Configuración de bolsillos |
| `apps/web/composables/useDashboardData.ts`, `components/dashboard/KpiCards.vue` | Subtítulo de bolsillos en el KPI |
| `apps/web/components/history/HistoryFilters.vue`, `EditTransactionPanel.vue` | Filtro y edición por bolsillo |

---

### Tarea 1: Tipos y saldo del bolsillo (core)

**Files:**
- Modify: `packages/core/src/types/category.ts`, `packages/core/src/types/transaction.ts`, `packages/core/src/index.ts`
- Create: `packages/core/src/pockets/balance.ts`, `packages/core/src/pockets/balance.test.ts`

**Interfaces:**
- Produces:
  - `Category.openingBalance?: number`, `Category.trackingStartDate?: string`, `Category.bank?: string`
  - `Transaction.sourcePocketId?: string`, `Transaction.sourcePocketName?: string`
  - `RemovableTransactionField = 'creditCardId' | 'creditCardBank' | 'sourcePocketId' | 'sourcePocketName'`
  - `isPocketConfigured(category: Category): boolean`: exige `isSaving`, `openingBalance` entero y `trackingStartDate` válida (misma regla que `isCardConfigured`)
  - `computePocketBalance(pocket: Category, transactions: Transaction[], today: string): number | null`
  - `selectablePockets(categories: Category[]): Category[]`: los activos (`archivedAt == null`), con `isSaving` y configurados, ordenados por nombre
  - Exportados desde `packages/core/src/index.ts` con `export * from './pockets/balance'`

- [ ] **Step 1: Escribir los tests que fallan** en `pockets/balance.test.ts`. Usa el mismo estilo de helper `tx()` que `cards/balance.test.ts` y el bolsillo `{ id:'p', name:'Emergencias', isSaving:true, openingBalance:1000, trackingStartDate:'2026-10-01' }`:
  - `computePocketBalance(p, [aporte de 500 (categoryId 'p'), egreso con débito de 300 en 'car' con sourcePocketId 'p'], '2026-11-02')` → `1200`
  - excluye movimientos anteriores a `trackingStartDate` o posteriores a `today`, y los ingresos y `card_payment` con `categoryId 'p'` → queda solo el saldo inicial
  - **cuenta una fecha ISO de hoy:** `date: '2026-11-02T05:00:00.000Z'` con `today: '2026-11-02'` → se incluye
  - puede quedar negativo, sin recortar: un retiro de 5000 → `-4000`
  - sin configurar (falta `openingBalance`, o `isSaving` es false) → `null`
  - un egreso legado sin `type` (`type: undefined`) cuenta como aporte
  - un egreso en la categoría `'p'` que además tiene `sourcePocketId: 'p'` suma una vez como aporte y no resta
  - `selectablePockets` excluye los archivados, los que no son de ahorro y los no configurados, y ordena por nombre

- [ ] **Step 2: Comprobar que fallan**
  Run: `npm test -w packages/core -- pockets`
  Expected: FAIL (`Cannot find module './balance'`)

- [ ] **Step 3: Implementar los tipos y `pockets/balance.ts`**
  Regla de `computePocketBalance`: con `d = tx.date.slice(0, 10)`, omitir el movimiento si `d < trackingStartDate`, si `d > today` o si no es egreso (`(tx.type ?? 'expense') === 'expense'`). Sumar `amount` si `tx.categoryId === pocket.id`. Restar `amount` si `tx.sourcePocketId === pocket.id` y su categoría no es el mismo bolsillo.

- [ ] **Step 4: Correr los tests y el typecheck**
  Run: `npm test -w packages/core && npm run typecheck -w packages/core`
  Expected: PASS, sin errores de tipos.

- [ ] **Step 5: Commit**
  `git commit -m "feat(core): pocket fields and balance"`

### Tarea 2: Totales del periodo, barra del resumen y filtro de historial (core)

**Files:**
- Modify: `packages/core/src/analytics/period.ts`, `period.test.ts`, `history.ts`, `history.test.ts`

**Interfaces:**
- Consumes: los campos de la Tarea 1.
- Produces:
  - `PeriodTotals.fromPockets: number`: suma de los egresos con `sourcePocketId` cuya `categoryId` **no** es de ahorro
  - `remaining = income − spent − saved + fromPockets`
  - `computeSummaryBar(t: { income: number; spentFromAvailable: number; saved: number; pending: number }): { key: 'spent' | 'saved' | 'pending' | 'free'; value: number }[]`: tramos recortados en el orden gastado → apartado → por pagar → libre, que suman `income`. Devuelve `[]` si `income <= 0`
  - `PaymentFilter` suma `{ kind: 'pocket'; pocketId: string }`: egresos con `sourcePocketId === pocketId`
  - `HistorySummary.net` sigue usando `remaining`, sin cambio de firma

- [ ] **Step 1: Escribir los tests que fallan**
  - `computePeriodTotals` con ingreso 6.000.000, egreso desde Disponible 2.100.000, egreso desde bolsillo 800.000 (`sourcePocketId:'savings'`, categoryId 'food') y aporte 1.000.000 a 'savings' → `{ spent: 2_900_000, saved: 1_000_000, fromPockets: 800_000, remaining: 2_900_000 }`
  - un egreso en categoría de ahorro con `sourcePocketId` → `fromPockets` 0 y cuenta en `saved`
  - un egreso desde un bolsillo **archivado** (`archivedAt: 1`) → sigue sumando en `fromPockets`
  - `computeSummaryBar({ income: 6e6, spentFromAvailable: 2.1e6, saved: 1e6, pending: 7e5 })` → valores `[2.1e6, 1e6, 7e5, 2.2e6]`, con las claves en ese orden
  - `computeSummaryBar` con `income: 0` → `[]`; con egresos mayores que los ingresos → los tramos suman `income` y `free` es 0
  - `filterHistory` con `{ kind: 'pocket', pocketId: 'savings' }` → solo los egresos con ese `sourcePocketId`

- [ ] **Step 2: Comprobar que fallan**
  Run: `npm test -w packages/core -- analytics`
  Expected: FAIL (`fromPockets` es undefined y `computeSummaryBar` no se exporta)

- [ ] **Step 3: Implementar** en `period.ts` y `history.ts`. Los tests existentes que comprueban `remaining` sin bolsillos no cambian.

- [ ] **Step 4: Correr toda la suite de core**
  Run: `npm test -w packages/core && npm run typecheck -w packages/core`
  Expected: PASS

- [ ] **Step 5: Commit**
  `git commit -m "feat(core): pocket spending in period totals and history"`

### Tarea 3: Edición de movimientos y configuración del bolsillo (core)

**Files:**
- Modify: `packages/core/src/editing/transaction-edit.ts`, `transaction-edit.test.ts`, `category-form.ts`, `category-form.test.ts`

**Interfaces:**
- Consumes: `selectablePockets` e `isPocketConfigured` (Tarea 1).
- Produces:
  - `TransactionEditForm.sourcePocketId: string | null` (`null` = Disponible). `toEditForm` lo completa.
  - `buildTransactionEdit(tx, form, categories, creditCards)`, con la misma firma:
    - con débito y un bolsillo distinto → `changes.sourcePocketId` + `changes.sourcePocketName` (el nombre se toma de `categories`);
    - con débito y `null` cuando `tx` tenía bolsillo → `removeFields` incluye `'sourcePocketId', 'sourcePocketName'`;
    - con crédito → se borran esos dos campos si existen.
  - `validateEditForm` suma un cuarto parámetro, `categories: Category[] = []`. Si hay `sourcePocketId` y la `categoryId` es de ahorro, devuelve `'Un gasto desde un bolsillo no puede ir a una categoría de ahorro'`.
  - `PocketSettingsForm { openingBalance: number | null; trackingStartDate: string; bank: string }`
  - `toPocketSettingsForm(category: Category): PocketSettingsForm`
  - `validatePocketSettings(form: PocketSettingsForm, today: string): string | null`, con los mensajes de `validateCardSettings`: `'Ingresa un saldo entero válido en COP'` y `'Ingresa una fecha de inicio válida hasta hoy'`
  - `buildPocketSettingsUpdate(category: Category, form: PocketSettingsForm): CategoryUpdate`: solo los campos que cambiaron; si `bank` queda vacío tras recortar espacios, se omite

- [ ] **Step 1: Escribir los tests que fallan**, uno por cada punto anterior. Incluye este caso: pasar a crédito un egreso con `sourcePocketId` → `removeFields` contiene `'sourcePocketId'` y `'sourcePocketName'`.
- [ ] **Step 2: Comprobar que fallan:** `npm test -w packages/core -- editing` → FAIL
- [ ] **Step 3: Implementar**
- [ ] **Step 4:** `npm test -w packages/core && npm run typecheck -w packages/core` → PASS. Correr también `npm test -w apps/web`, porque la web usa `validateEditForm` → PASS
- [ ] **Step 5: Commit** `git commit -m "feat(core): edit source pocket and pocket settings form"`

### Tarea 4: Servicio de saldos de bolsillos (core)

**Files:**
- Create: `packages/core/src/services/pockets.service.ts` y exportarlo en `services/index.ts`

**Interfaces:**
- Consumes: `getTransactions` (filtro `dateFrom`), `isPocketConfigured` y `computePocketBalance`.
- Produces: `getPocketBalances(pockets: Category[], today: string): Promise<ApiResponse<Record<string, number>>>`.
  - Hace **una sola** consulta, con `dateFrom` = la `trackingStartDate` más antigua de los bolsillos configurados y **sin `dateTo`** (con `dateTo: today`, las fechas ISO de hoy quedarían fuera).
  - Devuelve `{ [pocketId]: saldo }`, solo para los configurados.
  - Si no hay ninguno configurado, devuelve `{ data: {}, error: null }` sin consultar.

- [ ] **Step 1: Implementar** siguiendo el patrón `ApiResponse` de `card-payments.service.ts`.
- [ ] **Step 2: Verificar** `npm run typecheck -w packages/core` → sin errores.
- [ ] **Step 3: Commit** `git commit -m "feat(core): load pocket balances"`

### Tarea 5: Web — configurar bolsillos en categorías

**Files:**
- Modify: `apps/web/components/categories/CategoryPanel.vue`, `apps/web/composables/useCategoriesAdmin.ts`

**Interfaces:**
- Consumes: `PocketSettingsForm`, `toPocketSettingsForm`, `validatePocketSettings`, `buildPocketSettingsUpdate` (Tarea 3) y `cardToday`.
- Produces: `useCategoriesAdmin().savePocketSettings(category: Category, form: PocketSettingsForm): Promise<{ saved: boolean; error: string | null }>`, que llama a `updateCategory(category.id, buildPocketSettingsUpdate(...))`.

- [ ] **Step 1:** En el modo edición de una categoría con `isSaving`, agregar una sección «Bolsillo» con su propio botón de guardar:
  - «Saldo inicial» (`MoneyInput`, admite negativos);
  - «Fecha de inicio» (`input type=date`, con `max` = hoy);
  - «Banco (opcional)».
  Los errores de validación se muestran donde el panel ya muestra sus errores.
- [ ] **Step 2: Verificar** `npm test -w apps/web && npx nuxi typecheck apps/web` → PASS. A mano, con `npm run dev:web` y los emuladores: configurar «Ahorro» con 1.000.000 y la fecha de hoy, reabrir la categoría y comprobar que los valores se conservan.
- [ ] **Step 3: Commit** `git commit -m "feat(web): configure pockets from categories"`

### Tarea 6: Móvil — selector «Sale de» al registrar

**Files:**
- Create: `apps/mobile/composables/usePockets.ts` (exportarlo en `composables/index.ts`)
- Modify: `apps/mobile/pages/modules/CreateMovementForm.vue`, `CreateMovementForm.type.ts`, `apps/mobile/utils/movementToTransaction.ts`, `apps/mobile/pages/registrar.vue`, `apps/mobile/pages/pendientes.vue`

**Interfaces:**
- Consumes: `selectablePockets` y `getPocketBalances` (Tareas 1 y 4).
- Produces:
  - `usePockets(): { pockets: Ref<Category[]>; savingCategories: Ref<Category[]>; balances: Ref<Record<string, number>>; loading; error; fetchPockets(): Promise<void> }`, con estado a nivel de módulo como `useCreditCards`.
    - `pockets` = `selectablePockets(...)`.
    - `savingCategories` = las categorías de ahorro activas, configuradas o no; la usa la slide de la Tarea 8.
  - Prop de `CreateMovementForm`: `pockets: { id: string; name: string; balance: number | null }[]`, por defecto `[]`
  - `MovementPayload.sourcePocket?: { id: string; name: string }` y `MovementFormValue.sourcePocketId?: string`
  - El tipo local `Category` del formulario suma `isSaving?: boolean`
  - `movementToTransaction` agrega `sourcePocketId` y `sourcePocketName` solo si existe `payload.sourcePocket`

- [ ] **Step 1:** Cuando `type === 'expense' && paymentMethod === 'debit_card'`, mostrar «Sale de» con el mismo patrón visual que el selector de tarjetas:
  - chips «Disponible» y uno por bolsillo, con el formato «Ahorro · $1.250.000» (saldo en rojo si es negativo; sin monto si es `null`);
  - «Disponible» seleccionado por defecto;
  - si `pockets` está vacío, el aviso «Configura tus bolsillos desde Categorías en la web» en `text-body-sm text-on-surface-variant`.
- [ ] **Step 2:** Con un bolsillo elegido, `filteredCategories` excluye las categorías con `isSaving`, y si la categoría actual era de ahorro se limpia (`form.categoryId = ''`). Al cambiar a crédito, ingreso o pago de tarjeta, el bolsillo no viaja en el payload.
- [ ] **Step 3:** `registrar.vue` y `pendientes.vue` llaman a `fetchPockets()` en `onMounted` y pasan `pockets` combinado con `balances`. Después de guardar, `registrar.vue` vuelve a llamar a `fetchPockets()`.
- [ ] **Step 4: Verificar** `cd apps/mobile && npx vue-tsc --noEmit` → sin errores. A mano, con `npm run dev` y los emuladores:
  - registrar un egreso con débito de $50.000 desde «Ahorro» → el documento en Firestore tiene `sourcePocketId` y `sourcePocketName`;
  - registrarlo desde Disponible → el documento no tiene ninguno de los dos.
- [ ] **Step 5: Commit** `git commit -m "feat(mobile): choose source pocket on debit expenses"`

### Tarea 7: Móvil — resumen rediseñado (opción C)

**Files:**
- Modify: `apps/mobile/composables/useSummary.ts`, `apps/mobile/pages/index.vue`

**Interfaces:**
- Consumes: `PeriodTotals.fromPockets`, `PeriodTotals.remaining` y `computeSummaryBar` (Tarea 2).
- Produces: `useSummary()` expone `totalFromPockets: ComputedRef<number>`, y `totalRemaining` pasa a salir de `totals.remaining` (con un ref `currentTotalRemaining` a nivel de módulo, como `currentTotalSaved`).

- [ ] **Step 1:** `useSummary` guarda `remaining` y `fromPockets` de `computePeriodTotals`, y deja de calcular por su cuenta `income − spent − saved`.
- [ ] **Step 2:** En `index.vue`, reemplazar el anillo (el SVG, `ringSegments`, `selectedKey`, `toggleSection`, `isDimmed` y `centerSection`) por el diseño C de la spec:
  - número grande «Libre para gastar» = `totalRemaining − pendingTotal` (en `text-error` si es negativo), con `periodLabel` y «de {ingresos} de ingresos» debajo;
  - barra con `computeSummaryBar({ income, spentFromAvailable: totalSpent − totalFromPockets, saved, pending })` y los `COLORS`; si devuelve `[]`, no se muestra;
  - filas, en este orden: «Gastado de disponible», «Apartado», «Por pagar», «Libre», «+ Pagado con bolsillos» (solo si es > 0, con fondo verde `bg-emerald-50`) y «Gastaste en total» (`totalSpent`).
- [ ] **Step 3: Verificar** `npx vue-tsc --noEmit` → sin errores. A mano, con `npm run dev` y los números de la spec (ingreso 6M, egreso desde Disponible 2,1M, egreso desde bolsillo 800k, aporte 1M, recurrente pendiente 700k) → «Libre para gastar $2.200.000» y «Gastaste en total $2.900.000».
- [ ] **Step 4: Commit** `git commit -m "feat(mobile): summary without ring, with pocket spending"`

### Tarea 8: Móvil — slide «Bolsillos»

**Files:**
- Create: `apps/mobile/components/summary/PocketBalances.vue`
- Modify: `apps/mobile/pages/index.vue`

**Interfaces:**
- Consumes: `usePockets()` (Tarea 6).

- [ ] **Step 1:** `PocketBalances.vue` llama a `fetchPockets()` al montarse y muestra:
  - los bolsillos configurados, como «{nombre} · {banco}» con su saldo (en `text-error` si es negativo);
  - las categorías de ahorro activas sin configurar, atenuadas y con «Sin configurar»;
  - al final, «Total en bolsillos» (la suma de los configurados);
  - si no hay ninguno configurado, el aviso «Configura tus bolsillos desde Categorías en la web».
  Los estados de carga y de error siguen el patrón de `CardConsumption.vue`.
- [ ] **Step 2:** En `index.vue`, agregar una tercera slide y una tercera pestaña:
  - el arreglo de pestañas pasa a ser `['Resumen','Tarjetas','Bolsillos']`;
  - el texto de ayuda para deslizar deja de suponer que hay solo dos slides;
  - el `aria-label` del carrusel pasa a ser «Resumen, tarjetas y bolsillos».
- [ ] **Step 3: Verificar** `npx vue-tsc --noEmit` → sin errores. A mano: las tres pestañas se desplazan, y un saldo coincide con `computePocketBalance` para los datos de prueba.
- [ ] **Step 4: Commit** `git commit -m "feat(mobile): pockets slide on home"`

### Tarea 9: Web — KPI, filtro de historial y edición por bolsillo

**Files:**
- Modify: `apps/web/composables/useDashboardData.ts`, `apps/web/components/dashboard/KpiCards.vue`, `apps/web/components/history/HistoryFilters.vue`, `apps/web/components/history/EditTransactionPanel.vue`, `apps/web/pages/historial.vue` (para pasar las categorías si no llegan)

**Interfaces:**
- Consumes: `PeriodTotals.fromPockets`, `PaymentFilter { kind: 'pocket' }`, `TransactionEditForm.sourcePocketId`, `validateEditForm(..., categories)` y `selectablePockets`.
- Produces: `kpis.spent` suma el campo `fromPockets: number`.

- [ ] **Step 1:** En `KpiCards`, cuando `kpis.spent.fromPockets > 0`, la tarjeta de gastos muestra el subtítulo «incluye {formatCOP(fromPockets)} desde bolsillos».
- [ ] **Step 2:** En `HistoryFilters`, «Medio de pago» suma una opción `pocket:{id}` → «Desde {nombre}» por cada bolsillo de `selectablePockets(categories)`.
- [ ] **Step 3:** En `EditTransactionPanel`, con débito, agregar un `select` «Sale de» (Disponible y los bolsillos) enlazado a `form.sourcePocketId`. Al pasar a crédito se pone en `null`. Pasar `categories` a `validateEditForm`.
- [ ] **Step 4: Verificar** `npm test -w apps/web && npx nuxi typecheck apps/web` → PASS. A mano:
  - el filtro «Desde Ahorro» lista solo esos egresos;
  - editar uno a Disponible borra los dos campos del documento en Firestore.
- [ ] **Step 5: Commit** `git commit -m "feat(web): pocket KPI, filter and edit"`

### Tarea 10: Verificación completa

- [ ] **Step 1:** `npm test -w packages/core && npm test -w apps/web && npm run typecheck -w packages/core && (cd apps/mobile && npx vue-tsc --noEmit)` → todo en PASS, sin errores.
- [ ] **Step 2:** De punta a punta con los emuladores (`npm run emulators` + `npm run emulators:seed`):
  1. configurar «Emergencias» en la web (1.000.000, fecha de hoy);
  2. registrar en el móvil un egreso de 300.000 desde «Emergencias».
  Esperado: la slide muestra 700.000, «Libre para gastar» no baja esos 300.000 y «Gastaste en total» sube 300.000.
- [ ] **Step 3:** Hacer commit de los arreglos que aparezcan, con un mensaje `fix(...)`.
