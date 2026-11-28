# Captura automática de pagos desde notificaciones

Estado: borrador para aprobación del usuario. Alcance: solo la app móvil Android (`apps/mobile` + `packages/core`).

## Intención

Registrar cada pago a mano le genera ansiedad al usuario, pero necesita el registro completo para tener un control real de sus gastos. La app debe **capturar sola** los pagos a partir de las notificaciones de sus bancos y dejarlos en una bandeja **por confirmar**. Un aviso diario lo invita a revisarlos en un solo momento acotado, en vez de enfrentarse a cada pago cuando ocurre.

Éxito: ningún pago con tarjeta o transferencia de Nu, Nequi o Bancoomeva se pierde, y revisar el día toma pocos toques.

## Objetivos

- Leer las notificaciones de pago de **Nu**, **Nequi** y los **SMS de Bancoomeva** (estos llegan como notificación de la app de mensajes).
- Convertir cada una en un **pendiente** con monto, detalle, fecha, medio de pago, tarjeta y categoría sugerida cuando se puedan deducir.
- Mostrar una bandeja **Por confirmar** donde cada pendiente se confirma, se edita (con el formulario de registro actual) o se descarta.
- Enviar **un aviso diario a las 21:00**, solo si hay pendientes.
- Aprender la categoría por comercio: lo que el usuario asigna a un comercio se sugiere la próxima vez.
- Detectar coincidencias con gastos recurrentes para no registrar dos veces el mismo pago.

## No objetivos

- Registro instantáneo sin confirmación (posible evolución; ver «Camino al modo instantáneo»).
- Notificaciones de Google Pay / Wallet: no se escuchan. Los pagos con Google Pay igual generan la notificación del banco, así que no se pierden y se evita el duplicado Wallet + banco.
- Web (`apps/web`) e iOS.
- Ingresos y abonos a tarjeta: solo se capturan egresos.
- Permiso `READ_SMS`: no se usa. Da acceso a todo el historial y Google Play lo restringe a apps de mensajería.
- Configurar parsers desde la UI.

## Antiobjetivos (fallaría aunque funcione técnicamente)

- Que la función se vuelva otra fuente de presión: más de un aviso al día, avisos por cada pago o recordatorios insistentes.
- Guardar o enviar fuera del celular el contenido de notificaciones que no son pagos.
- Perder un pago en silencio: si una notificación filtrada como pago no se puede interpretar, igual se crea un pendiente con el texto original.

## Formatos de notificación (ejemplos reales)

| Origen | Texto | Resultado |
|---|---|---|
| Nu, compra | `Compra aprobada por $2.950,00` / `Tu compra en TIENDA D1 TUNJA CR 6 por $2.950,00 con tu tarjeta terminada en 8164 ha …` | Egreso, crédito, tarjeta Nu, detalle `TIENDA D1 TUNJA CR 6`, 2.950 |
| Nu, envío | `Enviaste $7.000,00` / `Le enviaste a ANA** YIB*** VEG*** BUS***** en su cuenta de Daviplata.` | Egreso, débito, detalle `ANA** YIB*** VEG*** BUS***** (Daviplata)`, 7.000 |
| Nequi, envío | `Envío de plata exitoso` / `Te contamos que el envío de plata por $1.000 fue exitoso. Puedes revisar en tus movimientos…` | Egreso, débito, detalle `Envío de plata`, 1.000 |
| Bancoomeva (SMS) | `Bancoomeva informa compra recurrente con T.Credito Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3` | Egreso, crédito, tarjeta Bancoomeva, detalle `GOPASS`, fecha 2026-11-22, 12.400 |

Notas:
- Los montos vienen en dos formatos: `$2.950,00` (Nu) y `$12,400.00` (Bancoomeva); Nequi no trae decimales (`$1.000`). Regla: si el último separador va seguido de exactamente dos dígitos, es el separador decimal y el otro es de miles. Se redondea a entero COP. Confundirlos convierte $12.400 en 12 pesos, así que cada formato lleva pruebas.
- Se usa el texto expandido de la notificación (`EXTRA_BIG_TEXT`, con respaldo en `EXTRA_TEXT`), no el truncado que se ve en pantalla.
- Fecha: la del texto si la trae (Bancoomeva); si no, la hora en que llegó la notificación (`postTime`).

## Enfoques considerados

1. **Plugin nativo que guarda el texto crudo; parsers en TypeScript** (elegido). Java solo filtra y guarda en cola local; `packages/core` interpreta y crea los pendientes en Firestore al abrir la app. Parsers con pruebas, en el lenguaje del resto del proyecto y fáciles de corregir cuando un banco cambie su texto. Costo: los pendientes llegan a Firestore solo al abrir la app.
2. **Plugin nativo que interpreta en Java.** Igual, pero con la lógica dividida entre dos lenguajes, más difícil de probar y cada corrección obliga a recompilar Android. Sin ventajas frente a 1.
3. **Plugin nativo que escribe directo en Firestore.** Inmediato en la nube con la app cerrada, pero agrega bastante Java y una segunda vía de acceso a Firestore fuera de `@cofinance/core`. Es la base para el modo instantáneo futuro.

El usuario eligió el 1.

## Diseño

### 1. Plugin nativo `PaymentCapture` (`apps/mobile/android/app/src/main/java/com/cofinance/app/`)

- **`PaymentNotificationListener`** (extiende `NotificationListenerService`, declarado en `AndroidManifest.xml` con `BIND_NOTIFICATION_LISTENER_SERVICE`).
  - Filtro por paquete: Nu, Nequi y las apps de SMS (Google Messages y Samsung Messages). Para las apps de SMS, además debe contener `Bancoomeva`.
  - Filtro de contenido: el texto debe contener un monto (`$` seguido de dígitos). Todo lo que no pasa los filtros se ignora de inmediato: no se guarda ni se registra en logs.
  - Lo que pasa se agrega a una **cola local** persistente (SharedPreferences con JSON o un archivo): `{ id, packageName, title, text, postTime }`. El `id` es un hash estable de `packageName + title + text + postTime`, para descartar repeticiones de la misma notificación (Android vuelve a publicar notificaciones actualizadas).
  - Al capturar, se programa el aviso diario (sección 4).
- **Plugin Capacitor** (`@CapacitorPlugin(name = "PaymentCapture")`, registrado en `MainActivity`) que expone:
  - `isPermissionGranted(): { granted }` y `openPermissionSettings()`, que abre *Acceso a notificaciones*.
  - `drainQueue(): { items }`, que devuelve la cola, y `ackQueue({ ids })`, que borra solo los ids ya guardados en Firestore. Así, si falla la escritura, nada se pierde.
  - `setPendingCount({ count })`, para que el aviso sepa si hay pendientes ya sincronizados.
  - `requestNotificationPermission()` (`POST_NOTIFICATIONS`, Android 13+), para poder mostrar el aviso.
- En la web, el plugin no existe: el wrapper TypeScript devuelve «no disponible» y la UI oculta la función.

### 2. Núcleo compartido (`packages/core`)

- **Tipo `PendingTransaction`** (colección nueva `pending_transactions`; agregar a `COLLECTIONS`):
  ```ts
  interface PendingTransaction {
    id: string              // = id de la captura nativa (idempotente)
    source: 'nu' | 'nequi' | 'bancoomeva' | 'unknown'
    rawText: string         // título + texto original
    amount: number | null   // null si no se pudo leer
    description: string
    date: string            // YYYY-MM-DD
    paymentMethod?: PaymentMethod
    creditCardId?: string
    creditCardBank?: string
    suggestedCategoryId?: string
    suggestedCategoryName?: string
    recurringExpenseId?: string   // coincidencia con un recurrente
    capturedAt: number
  }
  ```
  Usar el id de la captura como id del documento hace que volver a vaciar la cola no duplique nada.
- **Parsers** (`packages/core/src/capture/`): una función pura por origen, `(capture) => ParsedPayment | null`, más el parser de montos y uno de respaldo que devuelve `source: 'unknown'` con el monto si lo encuentra. Pruebas con vitest usando los cuatro ejemplos de la tabla, más casos de montos sin decimales y texto truncado.
- **Asignación de tarjeta**: se busca en `credit_cards` la tarjeta cuyo `bank` contenga el nombre del origen, sin distinguir mayúsculas ni tildes (no hay dos tarjetas del mismo banco). Si no hay coincidencia, el pendiente queda sin tarjeta y se completa al editar.
- **Memoria de categorías por comercio**: colección `merchant_categories`, con id igual al comercio normalizado (minúsculas, sin tildes, espacios colapsados, sin números de sucursal finales) y contenido `{ categoryId, categoryName, updatedAt }`. Se escribe al confirmar un pendiente con categoría. Se lee para sugerir la categoría de nuevos pendientes. Los destinatarios de transferencias, que vienen enmascarados (`ANA** …`), no se usan como clave.
- **Coincidencia con recurrentes**: si el comercio normalizado contiene, o está contenido en, el nombre normalizado de un `RecurringExpense`, se guarda `recurringExpenseId`. Si el recurrente tiene categoría, se usa como sugerencia.
- **Servicio `pending-transactions.service.ts`**: `createPendingTransactions(items)` (con `setDoc` por id, idempotente), `getPendingTransactions()`, `deletePendingTransaction(id)` y `confirmPendingTransaction(id, input: TransactionInput)`. Este último crea la transacción con `createTransaction` y, solo si eso funciona, borra el pendiente. Todos devuelven `{ data, error }`.

### 3. App móvil

- **Composable `usePendingTransactions`**: al montar la app y al volver a primer plano (`App` `resume`), vacía la cola nativa, interpreta, enriquece (tarjeta, categoría, recurrente), guarda en Firestore, confirma con `ackQueue` y actualiza `setPendingCount`. Expone `pending`, `count`, `loading`, `error`, `confirm`, `discard` y `update`.
- **Entrada en el inicio** (`pages/index.vue`): una franja discreta «N pagos por confirmar» que lleva a `/pendientes`. No aparece si N = 0. Sin globos rojos ni lenguaje de urgencia.
- **Página `/pendientes`**: lista de pendientes ordenados por fecha descendente. Cada uno muestra detalle, monto, fecha, medio de pago y tarjeta, y la categoría (sugerida o «Sin categoría»). Si aplica, muestra «Coincide con tu recurrente X». Acciones:
  - **Confirmar**, visible solo cuando hay categoría y monto. Crea la transacción, guarda la categoría del comercio y, si hay `recurringExpenseId`, marca el recurrente como pagado (`markPaid(id, amount)`).
  - **Editar**: abre `CreateMovementForm` con `initialValue` (tipo bloqueado en egreso, `lockType`) y al guardar confirma con los valores editados.
  - **Descartar**: borra el pendiente sin crear nada (por ejemplo, transferencias a cuentas propias).
  - Los pendientes con `amount: null` muestran el texto original y solo permiten Editar o Descartar.
- **Activación**: si el permiso no está concedido, `/pendientes` muestra una tarjeta explicando qué se lee y qué no, con el botón «Activar», que llama a `openPermissionSettings()`. Al volver a la app se vuelve a comprobar. En ese momento también se pide `POST_NOTIFICATIONS`.

### 4. Aviso diario

- Nativo, con `AlarmManager` (inexacto, `setAndAllowWhileIdle`) a las 21:00 hora local. Se programa al capturar y al abrir la app.
- Al dispararse muestra la notificación solo si `cola local + pendingCount > 0`: «Tienes N pagos por confirmar». Al tocarla abre la app en `/pendientes`. Un solo aviso por día; si se ignora, no se repite ese día.
- Si `pendingCount` y la cola están en 0, no se muestra nada.

### 5. Permisos y datos

- La app no incluye un archivo de reglas de Firestore. Habrá que permitir en la consola las colecciones `pending_transactions` y `merchant_categories` con el mismo alcance que `transactions`, sin ampliar el acceso público.
- `rawText` solo existe para pagos filtrados y se borra junto con el pendiente al confirmar o descartar.

## Camino al modo instantáneo

Confirmar es una sola función (`confirmPendingTransaction`). Un futuro interruptor «Registrar automáticamente» la llamaría apenas se crea el pendiente, si este tiene categoría sugerida. Para que además ocurra con la app cerrada habría que agregar la escritura nativa en Firestore (enfoque 3), reutilizando la lógica de los parsers.

## Decisiones tomadas por Claude (a revisar)

- Aviso a las 21:00, no configurable en esta etapa.
- Confirmar solo se habilita con categoría.
- Comercio normalizado como clave de memoria; transferencias enmascaradas excluidas.
- Coincidencia con recurrentes por contención de nombres normalizados.
- Cola local vaciada al abrir y al volver a primer plano, solo con sesión iniciada. Sin sesión, la cola espera.
- Al confirmar, `userId` y `username` salen del usuario actual, y la fecha sigue la misma convención que `registrar.vue` usa con `createTransaction`.
- Paquetes de Nu, Nequi y las apps de SMS: verificar los nombres exactos en el dispositivo durante la implementación, con un modo de depuración temporal que registre solo el nombre del paquete.

## Queda a criterio de quien implemente

- Estructura interna de la cola nativa y formato del hash.
- Diseño visual de la franja y de la página, siguiendo los patrones actuales (`AppShell`, `Card`, `BottomSheet`).
- Reprogramar la alarma tras reiniciar el teléfono (`BOOT_COMPLETED`) o aceptar que se reprograme en la siguiente captura o apertura.

## Validación

- `npm test -w packages/core`: parsers con los cuatro ejemplos reales y casos límite de montos.
- `npm run typecheck -w packages/core` y `vue-tsc` en `apps/mobile`.
- En el dispositivo: conceder el permiso, hacer o simular un pago por cada origen, abrir la app y ver el pendiente; confirmar, editar y descartar; comprobar que la transacción, el resumen y el recurrente se actualizan; verificar que el aviso de las 21:00 sale con pendientes y no sale sin ellos.
