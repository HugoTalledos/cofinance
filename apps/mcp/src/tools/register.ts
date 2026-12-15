import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { getCurrentBillingPeriodKey, getRecentBillingPeriodKeys } from '@cofinance/core'
import type { Category, RecurringExpense, Transaction } from '@cofinance/core'
import * as loaders from '../data/loaders'
import { buildLiquiditySnapshot, buildPocketStatuses } from '../analysis/liquidity'
import { buildPeriodSummary, buildSpendingTrends } from '../analysis/period'
import { buildCategoryList, buildRecurringList, selectTransactions } from '../analysis/listing'
import type { CardStatus, PeriodInfo } from '../analysis/types'

/** Dependencias de las tools; se inyectan para poder testear sin Firestore. */
export interface ToolDeps {
  today: () => string
  currentPeriodKey: () => string
  recentPeriodKeys: (count: number) => string[]
  periodInfo: (key: string) => PeriodInfo
  loadPeriodTransactions: (key: string) => Promise<Transaction[]>
  loadTransactionsRange: (dateFrom: string, dateTo: string) => Promise<Transaction[]>
  loadCategories: () => Promise<Category[]>
  loadRecurring: () => Promise<RecurringExpense[]>
  loadPocketBalances: (categories: Category[], today: string) => Promise<Record<string, number>>
  loadCardStatuses: (today: string) => Promise<CardStatus[]>
}

/** Implementación real: core + Firestore. */
export const defaultToolDeps: ToolDeps = {
  today: loaders.today,
  currentPeriodKey: getCurrentBillingPeriodKey,
  recentPeriodKeys: count => getRecentBillingPeriodKeys(count),
  periodInfo: loaders.periodInfo,
  loadPeriodTransactions: loaders.loadPeriodTransactions,
  loadTransactionsRange: loaders.loadTransactionsRange,
  loadCategories: loaders.loadCategories,
  loadRecurring: loaders.loadRecurring,
  loadPocketBalances: loaders.loadPocketBalances,
  loadCardStatuses: loaders.loadCardStatuses
}

const periodKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato YYYY-MM')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD')
const readOnly = { readOnlyHint: true } as const

const ok = (data: object): CallToolResult => ({
  structuredContent: data as Record<string, unknown>,
  content: [{ type: 'text', text: JSON.stringify(data) }]
})

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Ejecuta la lectura; si algo lanza, devuelve un error de tool legible en vez de romper la llamada. */
const run = async (what: string, read: () => Promise<object>): Promise<CallToolResult> => {
  try {
    return ok(await read())
  } catch (e) {
    return { isError: true, content: [{ type: 'text', text: `No se pudo leer ${what}: ${errorMessage(e)}` }] }
  }
}

/** Lectura opcional: si falla devuelve null para que el builder la marque como no disponible. */
const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null)

export function registerTools(server: McpServer, deps: ToolDeps): void {
  server.registerTool('get_liquidity_snapshot', {
    title: 'Liquidez actual',
    description:
      'Responde cuánto dinero hay disponible hoy y cuánto queda libre tras los pagos recurrentes pendientes del periodo de facturación actual. ' +
      'Fórmula: net = remaining (restante del periodo) + total de bolsillos − recurrentes pendientes (sin contar aportes a bolsillos); cashNow = remaining + bolsillos. ' +
      'La deuda de tarjetas se informa aparte y no se resta del neto (ya está descontada del restante). ' +
      'El cupo disponible de las tarjetas de crédito NO es dinero disponible y nunca entra en cashNow ni en net. ' +
      'Si bolsillos o tarjetas no se pudieron leer, aparecen en "unavailable".',
    annotations: readOnly
  }, () => run('los datos de liquidez', async () => {
    const today = deps.today()
    const period = deps.periodInfo(deps.currentPeriodKey())
    const [periodTransactions, categories, recurring] = await Promise.all([
      deps.loadPeriodTransactions(period.key), deps.loadCategories(), deps.loadRecurring()
    ])
    const [pocketBalances, cards] = await Promise.all([
      orNull(deps.loadPocketBalances(categories, today)), orNull(deps.loadCardStatuses(today))
    ])
    return buildLiquiditySnapshot({ period, periodTransactions, categories, pocketBalances, cards, recurring })
  }))

  server.registerTool('get_period_summary', {
    title: 'Resumen de un periodo',
    description:
      'Responde cuánto entró, cuánto se gastó y cuánto se ahorró en un periodo de facturación, con el detalle por categoría frente a su presupuesto. ' +
      'periodKey tiene formato YYYY-MM; si se omite se usa el periodo actual.',
    inputSchema: { periodKey: periodKey.optional() },
    annotations: readOnly
  }, ({ periodKey: key }) => run('el resumen del periodo', async () => {
    const period = deps.periodInfo(key ?? deps.currentPeriodKey())
    const [txs, categories] = await Promise.all([deps.loadPeriodTransactions(period.key), deps.loadCategories()])
    return buildPeriodSummary(period, txs, categories)
  }))

  server.registerTool('get_spending_trends', {
    title: 'Tendencias de gasto',
    description:
      'Responde cómo evolucionan ingresos, gasto y ahorro en los últimos periodos de facturación cerrados (sin el actual), del más antiguo al más reciente, ' +
      'con promedios y los cambios por categoría del último periodo frente al anterior. ' +
      'spent incluye el gasto pagado desde bolsillos; saved es el dinero movido a bolsillos (sigue siendo del hogar); ' +
      'monthlyCushion = income − (spent + saved).',
    inputSchema: { periods: z.number().int().min(1).max(24).default(6) },
    annotations: readOnly
  }, ({ periods }) => run('las tendencias de gasto', async () => {
    // El primer key es el periodo actual (abierto); se descarta y se ordena cronológicamente
    const keys = deps.recentPeriodKeys(periods + 1).slice(1).reverse()
    const [closed, categories] = await Promise.all([
      Promise.all(keys.map(async key => ({ period: deps.periodInfo(key), txs: await deps.loadPeriodTransactions(key) }))),
      deps.loadCategories()
    ])
    return buildSpendingTrends(closed, categories)
  }))

  server.registerTool('list_transactions', {
    title: 'Movimientos',
    description:
      'Responde qué movimientos (gastos, ingresos, pagos de tarjeta, ahorros) hubo en un periodo o rango de fechas, del más reciente al más antiguo. ' +
      'Con periodKey (YYYY-MM) se lee ese periodo y se ignoran las fechas; con dateFrom/dateTo (YYYY-MM-DD) se lee ese rango y el extremo que falte se toma del periodo actual; sin ninguno, el periodo actual. ' +
      'type: expense (gastos sin ahorros), saving (movimientos a bolsillos), income o card_payment. ' +
      'Los filtros categoryId y creditCardId aplican a gastos (creditCardId también incluye los pagos de esa tarjeta), como el historial de la app. ' +
      'total es el número de coincidencias antes del límite y truncated indica si se recortó.',
    inputSchema: {
      periodKey: periodKey.optional(),
      dateFrom: isoDate.optional(),
      dateTo: isoDate.optional(),
      type: z.enum(['expense', 'income', 'card_payment', 'saving']).optional(),
      categoryId: z.string().optional(),
      creditCardId: z.string().optional(),
      limit: z.number().int().min(1).max(500).default(100)
    },
    annotations: readOnly
  }, args => run('los movimientos', async () => {
    if (args.dateFrom && args.dateTo && args.dateFrom > args.dateTo) {
      throw new Error('dateFrom no puede ser posterior a dateTo')
    }
    const loadTxs = (): Promise<Transaction[]> => {
      if (args.periodKey) return deps.loadPeriodTransactions(args.periodKey)
      const current = deps.periodInfo(deps.currentPeriodKey())
      if (args.dateFrom || args.dateTo) {
        return deps.loadTransactionsRange(args.dateFrom ?? current.startDate, args.dateTo ?? current.endDate)
      }
      return deps.loadPeriodTransactions(current.key)
    }
    const [txs, categories] = await Promise.all([loadTxs(), deps.loadCategories()])
    const { type, categoryId, creditCardId, limit } = args
    return selectTransactions(txs, { type, categoryId, creditCardId, limit }, categories)
  }))

  server.registerTool('list_categories', {
    title: 'Categorías',
    description:
      'Responde qué categorías de gasto existen, con su presupuesto mensual y si son de ahorro o bolsillo. Por defecto omite las archivadas.',
    inputSchema: { includeArchived: z.boolean().default(false) },
    annotations: readOnly
  }, ({ includeArchived }) => run('las categorías', async () =>
    ({ categories: buildCategoryList(await deps.loadCategories(), includeArchived) })))

  server.registerTool('list_recurring_expenses', {
    title: 'Gastos recurrentes',
    description:
      'Responde qué pagos recurrentes hay, su monto (null si es variable), cómo se pagan y si ya se pagaron en el periodo de facturación actual.',
    annotations: readOnly
  }, () => run('los gastos recurrentes', async () =>
    ({ recurring: buildRecurringList(await deps.loadRecurring(), deps.currentPeriodKey()) })))

  server.registerTool('list_cards_and_pockets', {
    title: 'Tarjetas y bolsillos',
    description:
      'Responde la deuda, el cupo y las fechas de corte y pago de cada tarjeta de crédito, y el saldo de cada bolsillo de ahorro. ' +
      'Una tarjeta o bolsillo sin configurar tiene saldo null (no 0). El cupo disponible no es dinero disponible.',
    annotations: readOnly
  }, () => run('las tarjetas y bolsillos', async () => {
    const today = deps.today()
    const categories = await deps.loadCategories()
    const [cards, balances] = await Promise.all([
      deps.loadCardStatuses(today), deps.loadPocketBalances(categories, today)
    ])
    return { cards, pockets: buildPocketStatuses(categories, balances) }
  }))
}
