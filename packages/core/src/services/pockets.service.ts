import { getTransactions } from './transactions.service'
import { computePocketBalance, isPocketConfigured } from '../pockets/balance'
import type { ApiResponse, Category } from '../types'

/**
 * Saldo de cada bolsillo configurado, en una sola consulta desde la fecha de inicio
 * más antigua. Sin dateTo: las fechas ISO de hoy quedarían fuera de 'YYYY-MM-DD'.
 * Recibe todas las categorías: las de ahorro sirven para descartar traspasos.
 */
export const getPocketBalances = async (pockets: Category[], today: string): Promise<ApiResponse<Record<string, number>>> => {
  const configured = pockets.filter(isPocketConfigured)
  if (configured.length === 0) return { data: {}, error: null, loading: false }
  const dateFrom = configured.map(p => p.trackingStartDate!).sort()[0]
  const result = await getTransactions({ dateFrom })
  if (result.error) return { data: null, error: result.error, loading: false }
  const balances: Record<string, number> = {}
  for (const p of configured) balances[p.id] = computePocketBalance(p, result.data ?? [], today, pockets)!
  return { data: balances, error: null, loading: false }
}
