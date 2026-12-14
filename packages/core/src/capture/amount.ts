/** Interpreta un monto en pesos con formato colombiano (1.000,00) o US (1,000.00). */
export function parseAmount(raw: string): number | null {
  const token = raw.match(/\$\s?[\d.,]+/)?.[0]
  if (!token) return null
  // Quita "$", espacios y puntuación final de oración
  const num = token.replace(/[$\s]/g, '').replace(/[.,]+$/, '')
  if (!/\d/.test(num)) return null
  const dec = num.match(/^(.*\d)[.,](\d{2})$/)
  const intPart = (dec ? dec[1] : num).replace(/[.,]/g, '')
  const decPart = dec ? Number(dec[2]) : 0
  return Math.round(Number(intPart) + decPart / 100)
}
