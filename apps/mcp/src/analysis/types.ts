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
  notes: string[]                                  // textos fijos para Claude
}
