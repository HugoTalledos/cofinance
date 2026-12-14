import { getTransactions, getTransactionsWhereIn } from './transactions.service'
import { computePocketBalance, isPocketConfigured } from '../pockets/balance'
import type { ApiResponse, Category, Transaction } from '../types'

/**
 * Solo los movimientos que mueven los bolsillos: aportes (categoría = bolsillo) y gastos
 * pagados desde un bolsillo. Si una consulta falla (típicamente por un índice compuesto
 * que aún no existe), vuelve a la consulta amplia para que los saldos sigan cargando.
 */
const getPocketMovements = async (ids: string[], dateFrom: string): Promise<ApiResponse<Transaction[]>> => {
  const [deposits, withdrawals] = await Promise.all([
    getTransactionsWhereIn('categoryId', ids, dateFrom),
    getTransactionsWhereIn('sourcePocketId', ids, dateFrom),
  ])
  const failed = deposits.error || withdrawals.error
  if (!failed) {
    // Un mismo movimiento puede salir en ambas consultas: se cuenta una vez
    const byId = new Map<string, Transaction>()
    for (const tx of [...(deposits.data ?? []), ...(withdrawals.data ?? [])]) byId.set(tx.id, tx)
    return { data: [...byId.values()], error: null, loading: false }
  }
  console.warn('[cofinance] Consulta de bolsillos sin índice; se usa la consulta amplia.', failed)
  return getTransactions({ dateFrom })
}

/**
 * Saldo de cada bolsillo configurado desde la fecha de inicio más antigua.
 * Sin dateTo: las fechas ISO de hoy quedarían fuera de 'YYYY-MM-DD'.
 * Recibe todas las categorías: las de ahorro sirven para descartar traspasos.
 */
export const getPocketBalances = async (pockets: Category[], today: string): Promise<ApiResponse<Record<string, number>>> => {
  const configured = pockets.filter(isPocketConfigured)
  if (configured.length === 0) return { data: {}, error: null, loading: false }
  const dateFrom = configured.map(p => p.trackingStartDate!).sort()[0]
  const result = await getPocketMovements(configured.map(p => p.id), dateFrom)
  if (result.error) return { data: null, error: result.error, loading: false }
  const balances: Record<string, number> = {}
  for (const p of configured) balances[p.id] = computePocketBalance(p, result.data ?? [], today, pockets)!
  return { data: balances, error: null, loading: false }
}
