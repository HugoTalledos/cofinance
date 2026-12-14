# Bolsillos: saldo y gastos desde las categorías de ahorro

Estado: listo para aprobación del usuario. Alcance: `packages/core`, `apps/mobile` y `apps/web`.

## Intención

El usuario tiene el dinero repartido en bolsillos de sus bancos (Ahorro, Emergencias y otros, como las cajitas de Nu o los bolsillos de Nequi). Hoy la app sabe **apartar** dinero: un egreso en una categoría marcada como ahorro (`isSaving`) baja el restante del mes sin contar como gastado, y un gasto recurrente hace ese aporte cada mes. Lo que falta:

1. saber **cuánto hay hoy** en cada bolsillo (saldo acumulado, no solo lo apartado en el mes),
2. registrar que un pago **salió de un bolsillo**,
3. tener **más bolsillos** identificables, además de Ahorro y Emergencias.

La idea del usuario: replicar el concepto de las tarjetas, pero en débito. Así como en crédito eliges la tarjeta, en débito eliges de dónde sale el dinero.

Éxito: el usuario ve el saldo real de cada bolsillo, y pagar algo con un bolsillo no distorsiona el restante del mes.

## Objetivos

- Cada categoría de ahorro es un **bolsillo** con saldo inicial, fecha de inicio del seguimiento y banco opcional, como las tarjetas.
- **Aportar** a un bolsillo sigue siendo un egreso en su categoría de ahorro. Los aportes y el gasto recurrente actuales no cambian.
- Al registrar un egreso con **débito** se elige el origen: **Disponible** (por defecto) o un bolsillo.
- Un gasto pagado desde un bolsillo:
  - **cuenta como gastado** en su categoría (ej. Vehículo), para seguir viendo en qué se va el dinero;
  - **no baja el restante del mes**, porque ese dinero ya se había apartado (restarlo de nuevo lo contaría dos veces);
  - **baja el saldo del bolsillo**.
- Saldo del bolsillo = saldo inicial + aportes − gastos pagados desde él, desde la fecha de inicio hasta hoy.
- Crear un bolsillo nuevo = crear una categoría marcada como ahorro, donde ya se crean hoy.

## No objetivos

- Traspasos entre bolsillos, o de un bolsillo de vuelta a Disponible sin un gasto.
- Pagar una tarjeta de crédito desde un bolsillo.
- Elegir el bolsillo de origen en gastos recurrentes o en la captura automática: los pendientes capturados salen de Disponible y se pueden editar al confirmar.
- Ingresos que entran directo a un bolsillo: un ingreso sigue sumando a Disponible.
- Una colección aparte de bolsillos o cuentas (ver Enfoques).

## Antiobjetivos (fallaría aunque funcione técnicamente)

- Que un gasto desde un bolsillo reste dos veces: una al apartar y otra al gastar.
- Romper o reinterpretar los movimientos existentes. Sin origen, un egreso sigue saliendo de Disponible, igual que hoy.
- Que registrar un gasto se vuelva más lento: el origen por defecto es Disponible y no pide nada extra.

## Enfoques

- **A. El bolsillo es la categoría de ahorro (elegido).** Ahorro y Emergencias ya funcionan como bolsillos. Se les agregan los campos de seguimiento de las tarjetas, y el egreso guarda el bolsillo de origen. Reutiliza los aportes, el gasto recurrente y la pantalla de categorías. Costo: la categoría mezcla dos ideas, y su `budget` pasa a leerse como meta mensual de aporte.
- **B. Colección `pockets` aparte, como `credit_cards`.** Las categorías de ahorro apuntarían a un bolsillo. Separa los conceptos y permite que varias categorías alimenten un bolsillo, pero agrega un servicio, una pantalla y una relación que hoy no se necesitan.
- **Descartado: tipo de movimiento «traspaso»** que reemplace las categorías de ahorro. Obliga a migrar datos y el gasto recurrente, y a rehacer la lógica de apartado, para llegar al mismo resultado.

El usuario eligió A.

## Modelo de datos

### `Category` (solo cuando `isSaving`)

| Campo | Tipo | Nota |
|---|---|---|
| `openingBalance` | `number?` | Entero COP, saldo del bolsillo en la fecha de inicio |
| `trackingStartDate` | `string?` | `YYYY-MM-DD`, no futura |
| `bank` | `string?` | Banco donde vive el bolsillo, solo informativo |

Un bolsillo está **configurado** si tiene `openingBalance` entero y `trackingStartDate` válida, con la misma regla que `isCardConfigured`.

### `Transaction`

| Campo | Tipo | Nota |
|---|---|---|
| `sourcePocketId` | `string?` | Id de la categoría de ahorro de la que salió el dinero. Solo en egresos con `paymentMethod: 'debit_card'` |
| `sourcePocketName` | `string?` | Nombre del bolsillo, denormalizado como `creditCardBank` |

Si no tiene `sourcePocketId`, el egreso salió de Disponible. Los datos existentes no se migran.

## Cálculos (`packages/core`)

- **Saldo del bolsillo** (`computePocketBalance(category, transactions, today)`, nuevo, junto a `cards/balance.ts`), contando solo movimientos con `trackingStartDate ≤ date ≤ today`:
  - `+` egresos cuya `categoryId` es el bolsillo (aportes)
  - `−` egresos con `sourcePocketId` igual al bolsillo
  - Devuelve `null` si el bolsillo no está configurado.
- **Totales del periodo** (`computePeriodTotals`): se agrega `fromPockets`, la suma de los egresos con `sourcePocketId`. Esos egresos siguen sumando en `spent` y en `spentByCategory`. Entonces `remaining = income − spent − saved + fromPockets`.
- `summarizeHistory.net` usa el mismo `remaining`, así que historial y dashboard quedan consistentes.

## Registro de movimientos (móvil)

`CreateMovementForm`: cuando el tipo es egreso y el medio es **débito**, aparece **«Sale de»**, con el mismo patrón visual que el selector de tarjetas en crédito:

```
Medio de pago   [ Crédito ] [ Débito ]
Sale de         [ Disponible ] [ Ahorro · $1.250.000 ] [ Emergencias · $3.000.000 ] …
```

- Por defecto: Disponible.
- Opciones: bolsillos activos (no archivados) y configurados, con su saldo actual.
- Con un bolsillo elegido, las categorías de ahorro no aparecen como categoría del gasto, porque eso sería un traspaso y queda fuera de alcance.
- `MovementPayload` y `MovementFormValue` llevan `sourcePocket?: { id, name }` / `sourcePocketId?`, igual que `creditCard`.
- Confirmar un pendiente usa el mismo formulario, así que también permite elegir el bolsillo.

## Configuración de bolsillos (solo web, decidido por el usuario)

El móvil es solo un punto de entrada, sin configuraciones. Mientras no haya bolsillos configurados, el móvil muestra «Configura tus bolsillos desde Categorías en la web», igual que con las tarjetas.

En la pantalla de categorías (`CategoryPanel`), cuando la categoría está marcada como ahorro se muestran saldo inicial, fecha de inicio y banco. La validación es la de `validateCardSettings` (saldo entero, fecha válida no futura).

## Dónde se ven los saldos (decidido por el usuario)

- En el selector «Sale de» del formulario.
- En el **inicio del móvil**, como una slide más del carrusel junto a «Resumen» y «Tarjetas»: cada bolsillo con su saldo actual.
- No hay página de bolsillos en la web en esta fase.

El móvil necesita cargar los movimientos desde la `trackingStartDate` más antigua de los bolsillos configurados, no solo los del periodo: es una consulta nueva por rango de fechas, como la de `getCardTrackingTransactions`.

## Pantalla de resumen del inicio (rediseño, opción C elegida por el usuario)

Hoy el anillo cumple *Libre + Por pagar + Gastado + Apartado = Ingresos*. Un gasto desde un bolsillo cuenta como gastado pero no baja el restante, así que esa suma deja de cuadrar. El usuario eligió **quitar el anillo** y reemplazarlo por un número grande, una barra y una lista:

```
┌ Resumen | Tarjetas | Bolsillos ┐
│ LIBRE PARA GASTAR              │
│ $2.200.000                     │
│ Dic 2026 · de $6.000.000 de ingresos │
│ [███gastado██|apartado|por pagar|█████libre█████] │
│ ● Gastado de disponible  $2.100.000 │
│ ● Apartado               $1.000.000 │
│ ● Por pagar                $700.000 │
│ ● Libre                  $2.200.000 │
│ + Pagado con bolsillos     $800.000 │
│ Gastaste en total        $2.900.000 │
└────────────────────────────────┘
```

- **Libre** = restante − por pagar, igual que hoy: `income − (spent − fromPockets) − saved − pending`.
- La barra representa los ingresos y sus cuatro tramos (gastado de disponible, apartado, por pagar, libre) suman los ingresos. Se recorta en el mismo orden que el anillo actual si los egresos superan los ingresos. Si el libre es negativo, el número va en rojo (`text-error`), como hoy.
- «Gastado de disponible» = `spent − fromPockets`. «Pagado con bolsillos» = `fromPockets`; la fila se oculta cuando es 0. «Gastaste en total» = `spent`.
- `useSummary.totalRemaining` debe usar `totals.remaining` de core, en lugar de calcular su propio `income − spent − saved`.
- Se pierde la interacción de tocar un tramo del anillo para verlo en el centro; la lista ya muestra cada valor. Decisión mía: no se reemplaza por otra interacción.
- Colores: los de `COLORS` en `pages/index.vue` (libre `#0F172A`, por pagar `#920028`, gastado `#64748B`, apartado `#059669`). La fila de bolsillos usa el verde claro de la maqueta.

## Slide «Bolsillos» (decisión mía, a revisar)

```
┌ Resumen | Tarjetas | Bolsillos ┐
│ Ahorro · Nu          $1.250.000 │
│ Emergencias · Nequi  $3.000.000 │
│ Viaje · Nu             $420.000 │
│ Total en bolsillos   $4.670.000 │
└────────────────────────────────┘
```

Lista de bolsillos configurados con banco y saldo (negativo en rojo) y el total. Si no hay bolsillos configurados, muestra el aviso de configurar desde la web. Si hay categorías de ahorro sin configurar, se listan atenuadas con «Sin configurar». Solo lectura, sin pantalla de detalle en esta fase.

## KPI de la web

El dashboard web usa `computePeriodTotals`, así que su «Restante» cambia con la nueva fórmula. El KPI de gastos muestra el total con un subtítulo «incluye $X desde bolsillos» cuando `fromPockets > 0`. Decisión mía.

## Historial y edición (web)

- El filtro de medio de pago agrega una opción por bolsillo («Desde Ahorro», etc.).
- `EditTransactionPanel` permite ver y cambiar el bolsillo de origen de un egreso con débito. Si se cambia a crédito o a ingreso, se borran `sourcePocketId` y `sourcePocketName` (como `RemovableTransactionField`).

## Decisiones del implementador (marcadas)

- Nombres de campos (`sourcePocketId`, `sourcePocketName`, `openingBalance`, `trackingStartDate`, `bank`): decisión mía, siguiendo el patrón de tarjetas.
- No se bloquea un gasto que deje el bolsillo en negativo: se muestra el saldo y se permite (los saldos iniciales pueden ser aproximados). Decisión mía.
- Si un bolsillo se renombra, `sourcePocketName` de los movimientos viejos no se actualiza, igual que pasa hoy con `categoryName`. Decisión mía.

## Fuera de esta fase (posibles siguientes pasos)

Traspasos entre bolsillos y de vuelta a Disponible, pagar tarjetas desde un bolsillo, sugerir el bolsillo en la captura automática.
