/**
 * Interfaces para la colección 'categories'
 */

export interface Category {
  id: string
  userId: string
  name: string
  budget: number
  createdAt: number
  icon?: string
  color?: string
  /**
   * Categoría de ahorro (ej: Ahorro, Emergencias). Sus egresos se restan del
   * dinero restante pero no cuentan como gastado. Ausente equivale a false.
   */
  isSaving?: boolean
  /** Bolsillo (solo con isSaving): saldo entero COP en trackingStartDate */
  openingBalance?: number
  /** Bolsillo: fecha YYYY-MM-DD desde la que se sigue el saldo */
  trackingStartDate?: string
  /** Bolsillo: banco donde vive, solo informativo */
  bank?: string
  /** Marca de tiempo de archivado. Ausente = categoría activa. */
  archivedAt?: number
}

/**
 * Datos requeridos para crear una nueva categoría
 */
export type CategoryInput = Omit<Category, 'id' | 'createdAt'>

/**
 * Datos permitidos para actualizar una categoría
 */
export type CategoryUpdate = Partial<Omit<Category, 'id' | 'userId' | 'createdAt'>>

/**
 * Filtros para consultar categorías
 */
export interface CategoryFilters {
  userId: string
  name?: string
}
