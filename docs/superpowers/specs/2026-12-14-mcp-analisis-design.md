# MCP de análisis financiero: connector de Claude de solo lectura

Estado: aprobado por el usuario (2026-12-14). Alcance: nueva app `apps/mcp`, ajuste en `packages/core`, despliegue en Cloud Run.

## Intención

El usuario quiere que **Claude** (claude.ai, Desktop, móvil) tenga acceso a sus finanzas mediante un connector personalizado, para:

1. **Cuadrar presupuestos de proyectos nuevos.** Ejemplo: aparece un negocio en el que hay que invertir; Claude mira los números reales y responde «puedes poner máximo $X sin quedar en números rojos, y tu margen mensual queda en $Y».
2. **Saber cuándo el dinero se está acabando.** En esta versión, solo cuando el usuario pregunta (ver No objetivos).

Hoy las apps (`apps/mobile`, `apps/web`) leen Firestore directamente desde el cliente, sin backend propio. El connector es un tercer cliente de `@cofinance/core`, esta vez desplegado como servidor.

Éxito: el usuario agrega el connector en Claude, inicia sesión con Google una vez y puede preguntar «¿cuánto puedo invertir en X?». La respuesta usa los mismos números que muestra la app, incluidos los periodos de facturación, con el cálculo desglosado.

## Definición de «números rojos» (decisión del usuario: opción B)

```
Dinero hoy      = restante del periodo actual + saldo de todos los bolsillos
Comprometido    = recurrentes sin pagar en el periodo actual (excepto aportes a bolsillos)
Neto            = Dinero hoy − Comprometido
Colchón mensual = ingreso promedio − (gastado + apartado) promedio, últimos N periodos cerrados
```

«Quedar en rojo» = Neto < 0.

**La deuda de tarjetas no se resta en el Neto (corrección hecha en la revisión del diseño).** En el core, una compra con crédito cuenta como gastada el día de la compra y ya baja el restante. El abono a la tarjeta (`card_payment`) no cuenta como gasto (`computePeriodTotals`, spec de control de tarjetas). Restar la deuda otra vez la contaría dos veces. La deuda se reporta como dato informativo: cuánto saldrá del banco cuando se pague la tarjeta, aunque ya esté descontada del presupuesto.

**Recurrentes que son aportes a un bolsillo** (categoría `isSaving`): no se cuentan como comprometidos. Pagarlos pasa dinero del restante al bolsillo y no cambia el Neto. Se listan aparte. (Decisión del diseñador.) El sobrante de periodos anteriores no se arrastra como «Disponible». Según el usuario, normalmente termina en ahorros (bolsillos), así que queda contado en el saldo de bolsillos.

El MCP entrega **las piezas desglosadas** y Claude hace el razonamiento y la explicación. El servidor no responde «puedes gastar X»: entrega los insumos.

## Objetivos

- Nueva app `apps/mcp` en el monorepo: servidor MCP por HTTP (Streamable HTTP) que reutiliza `@cofinance/core`.
- Solo **tools de lectura**. No se registra ninguna tool que escriba.
- OAuth compatible con los connectors remotos de Claude, con inicio de sesión de Google y lista de correos autorizados.
- Desplegable en **Cloud Run**, en el mismo proyecto de Google Cloud que Firebase.
- Los cálculos salen de las funciones existentes del core. No se duplica lógica de negocio.

## No objetivos

- Tools que escriban (crear, editar o borrar movimientos, pagar tarjetas, confirmar pendientes).
- El disparador de avisos proactivos (tarea programada de Claude, notificación push). Viene después y consumirá `get_liquidity_snapshot`.
- Registrar el saldo real de la cuenta principal (la opción C descartada).
- Editar el cupo de las tarjetas desde mobile o web.
- Cambiar cómo mobile y web acceden a datos: siguen leyendo Firestore directo.
- Multiusuario con datos separados: los datos son del hogar y quien entra ve todo.

## Antiobjetivos (fallaría aunque funcione técnicamente)

- Que el MCP muestre números distintos a los de la app: otro periodo, otro «restante», otro saldo de bolsillo o tarjeta.
- Que alguien fuera de la lista de correos pueda leer datos, o que el connector quede expuesto sin login.
- Que el servidor pueda modificar datos financieros a través de una tool.
- Romper mobile o web al adaptar el core a Node.

## Enfoques

**Cómo autenticarse ante Claude (OAuth):**

- **A. OAuth propio en el servidor, con «Iniciar sesión con Google» (elegido por el usuario).** El servidor actúa como servidor de autorización usando el soporte del SDK oficial de MCP (`@modelcontextprotocol/sdk`: registro dinámico de clientes, PKCE, endpoints de metadatos). El login se delega a Google y se aceptan solo los correos de la lista. Todo queda en Google/Firebase, sin proveedores nuevos. Costo: el código de autenticación es propio.
- **B. Proveedor externo** (WorkOS AuthKit, Auth0, Stytch). Menos código delicado, pero agrega una cuenta y una dependencia, y la identidad pasa por un tercero.
- **Descartado: URL secreta sin login.** Cualquiera con la URL vería todas las finanzas.

**Cómo lee Firestore el servidor:**

- **Elegido: el core tal cual, con el SDK cliente de Firebase autenticado como un usuario de servicio** (`uid: mcp-reader`). El servidor emite un custom token para ese usuario con el Admin SDK (credenciales por defecto de Cloud Run) y hace `signInWithCustomToken`. Los services del core no cambian y las reglas de Firestore siguen aplicando.
- Descartado: reescribir las lecturas con el Admin SDK. Su API es distinta a la del SDK modular, se saltaría las reglas y duplicaría los services.

**Alcance general (decidido antes):** se descartó convertir el core en una API central por la que pasen todos los clientes (refactor grande sin beneficio para este objetivo).

## Diseño

### Estructura

```
apps/mcp/
  package.json         # workspace, depende de @cofinance/core, @modelcontextprotocol/sdk, firebase, firebase-admin
  src/
    server.ts          # HTTP (Express), monta /mcp y el router OAuth
    auth/              # proveedor OAuth: Google login, lista de correos, emisión y verificación de tokens
    firebase.ts        # configureFirebase + signInWithCustomToken como mcp-reader
    tools/             # una tool por archivo; solo lecturas
  Dockerfile
  .env.example
```

Corre con Node 24. El core se publica como TypeScript sin compilar (`main: src/index.ts`), así que la app lo empaqueta con un bundler (esbuild o tsup) para producir un JS autocontenido para la imagen. Queda a elección del constructor.

### Ajuste en `packages/core`

**Cupo de tarjetas (añadido durante la revisión, aprobado por el usuario).** `CreditCard` gana el campo opcional `creditLimit?: number` (entero COP, cupo total). Se llena a mano en la consola de Firebase, donde ya se crean las tarjetas. Mobile y web no cambian: editar el cupo desde la app queda fuera de esta versión. Cuando el campo existe, el MCP reporta cupo total, cupo disponible (`creditLimit − deuda`) y % usado. **El cupo nunca suma a «Dinero hoy» ni al neto**: es dinero prestado, y sumarlo empujaría a endeudarse, lo contrario del objetivo.

`services/firebase.ts` devuelve `null` cuando `typeof window === 'undefined'` (resto del SSR). Hay que permitir inicializar en Node sin cambiar el comportamiento de mobile y web, que tienen `ssr: false`. Por ejemplo, quitando la guarda o haciéndola opcional en `configureFirebase`. Los tests existentes del core deben seguir pasando.

### Autenticación (enfoque A)

1. Claude descubre los metadatos OAuth del servidor, se registra (registro dinámico) e inicia el flujo con PKCE.
2. `/authorize` redirige a Google (cliente OAuth web en el mismo proyecto de GCP). El servidor verifica el ID token de Google y exige `email_verified` y que el correo esté en `ALLOWED_EMAILS`.
3. El servidor emite su propio access token (y refresh token) para Claude. Cada request a `/mcp` exige un token válido: sin token, o con un correo no autorizado, recibe 401 o 403.
4. Clientes registrados, códigos de autorización y tokens se guardan en Firestore, en colecciones exclusivas del servidor (prefijo `mcp_oauth_`), escritas con el Admin SDK. La alternativa de tokens firmados sin estado queda a elección del constructor si simplifica, siempre que se puedan revocar todos rotando el secreto.

### Acceso a datos

- Al arrancar: `configureFirebase(config pública)`, luego el Admin SDK crea un custom token para `mcp-reader` con el claim `role: 'mcp-reader'`, y se hace `signInWithCustomToken`. La sesión se renueva sola mediante el SDK.
- El claim permite, como paso posterior, endurecer las reglas de Firestore para que esa identidad solo lea. Las reglas de producción no están versionadas en el repo. Ver Riesgos.
- **Zona horaria:** el core calcula días y periodos con la hora local (Colombia, inicio de periodo el día 24). El contenedor corre con `TZ=America/Bogota`.

### Tools (todas de solo lectura)

Montos en COP enteros, como en Firestore. Cada tool devuelve JSON estructurado y una descripción clara para Claude. Los periodos se identifican con la clave de periodo de facturación del core y se acompañan de su etiqueta legible (`formatBillingPeriodLabel`) y su rango de fechas.

| Tool | Entradas | Devuelve | Sale del core |
|---|---|---|---|
| `get_liquidity_snapshot` | — | Periodo actual; `remaining` del periodo; saldo por bolsillo y total; deuda por tarjeta y total; recurrentes pendientes del periodo (monto fijo, o `lastPaidAmount` como estimado si es variable, marcado como estimado) y total; `cashNow`, `committed` y `net` según la definición B. La deuda por tarjeta y su total van como informativos, fuera del neto. Los recurrentes de aporte a bolsillo van aparte | `getTransactions` del rango del periodo + `computePeriodTotals`; `getPocketBalances`; `getCreditCards` + `getCardTrackingTransactions` + `computeCardBalance`; `getRecurringExpenses` + `isPaidInPeriod` |
| `get_period_summary` | `periodKey?` (por defecto, el actual) | Ingresos, gastado, apartado, desde bolsillos, restante; gasto por categoría con presupuesto y % usado | `computePeriodTotals`, `buildCategoryComparison` |
| `get_spending_trends` | `periods` (por defecto 6, máximo 24) | Totales por periodo cerrado; promedios de ingreso, gasto y apartado; colchón mensual promedio; variación por categoría frente al periodo anterior | `getRecentBillingPeriodKeys`, `computePeriodTotals`, `buildCategoryComparison`, `percentChange` |
| `list_transactions` | `periodKey?`, `dateFrom?`, `dateTo?`, `categoryId?`, `type?`, `creditCardId?`, `limit` (por defecto 100, máximo 500) | Movimientos, más un indicador de si se recortó la lista | `getTransactions`, `filterHistory` |
| `list_categories` | `includeArchived?` | Categorías con presupuesto, si son de ahorro y si son bolsillo | `getCategories` |
| `list_recurring_expenses` | — | Recurrentes con monto, método de pago y si está pagado en el periodo actual | `getRecurringExpenses`, `isPaidInPeriod` |
| `list_cards_and_pockets` | — | Tarjetas (banco, días de corte y pago, configurada o no, deuda, cupo total, cupo disponible y % usado si hay `creditLimit`) y bolsillos (banco, saldo) | `getCreditCards`, `computeCardBalance`, `getPocketBalances` |

El saldo inicial de una tarjeta (`openingBalance`) es deuda anterior al seguimiento y nunca pasó por el restante. Se reporta por separado para que Claude pueda advertirlo.

Una tarjeta o bolsillo sin configurar aparece con saldo `null` y la marca `configured: false`, no con 0, para que Claude no lo cuente como «sin deuda».

### Errores

Los services devuelven `{ data, error }`. Si falla una lectura, la tool responde un error MCP (`isError: true`) con un mensaje legible y no datos parciales disfrazados de completos. La excepción es `get_liquidity_snapshot`: si falla una pieza secundaria (por ejemplo, un índice de bolsillos), puede devolver el resto con esa pieza marcada como no disponible, para que Claude lo diga.

### Desarrollo local y despliegue

- Local: `npm run dev -w apps/mcp` contra el emulador de Firestore existente (`npm run emulators`). Para probar sin Claude, una variable de solo desarrollo permite saltarse OAuth y probar las tools con el MCP Inspector. Nunca se activa en producción: el servidor se niega a arrancar si esa variable está presente con `NODE_ENV=production`.
- Producción: imagen Docker en Cloud Run, con la cuenta de servicio del proyecto (Admin SDK por credenciales por defecto). Secretos en Secret Manager: client secret de Google y secreto de firma de tokens. Variables de entorno: config pública de Firebase, `ALLOWED_EMAILS`, `PUBLIC_BASE_URL`, `TZ`.
- Scripts raíz: `dev:mcp`, `build:mcp`. Se documenta en `CLAUDE.md` y en un README de la app cómo desplegar y cómo agregar el connector en Claude.

### Pruebas

- Unitarias (vitest, como el core) para el armado de cada tool a partir de datos de ejemplo, en especial `get_liquidity_snapshot`: cuadra con la definición B, trata los recurrentes variables como estimados y marca las tarjetas y bolsillos sin configurar.
- Unitarias para la lista de correos y el rechazo de tokens inválidos.
- Prueba de punta a punta manual: emulador + MCP Inspector; luego Cloud Run + connector real en claude.ai.

## Riesgos y decisiones pendientes

- **Reglas de Firestore en producción:** no están en el repo. Si son como las del emulador (`request.auth != null` permite escribir), `mcp-reader` podría escribir técnicamente, aunque ninguna tool lo hace. Paso posterior recomendado: versionar las reglas y negar escrituras al claim `role: 'mcp-reader'`. También hay que confirmar que las reglas actuales permiten leer a un usuario de custom token; si filtran por correo o uid, habrá que añadir `mcp-reader`.
- **Índices compuestos:** las consultas nuevas reutilizan las del core. Si alguna combinación de filtros de `list_transactions` necesita un índice nuevo, se filtra en memoria antes que crear índices.
- **Costo de lecturas:** `get_spending_trends` con 24 periodos lee muchos movimientos. Se acepta en v1 (uso personal). Si molesta, se puede usar `monthly_summary`.

## Qué queda a criterio del constructor

Bundler, framework HTTP, tokens con estado o sin estado (respetando la revocación), formato exacto del JSON de cada tool, redacción de las descripciones de las tools y cómo se organizan los tests.
