/** Claims de Google que importan para decidir el acceso. */
export interface EmailClaims {
  email?: string
  email_verified?: boolean
}

/** true solo si el correo está verificado y en la lista (sin distinguir mayúsculas). */
export function isAllowed(claims: EmailClaims, allowed: string[]): boolean {
  if (claims.email_verified !== true || !claims.email) return false
  const email = claims.email.trim().toLowerCase()
  return allowed.some(a => a.trim().toLowerCase() === email)
}
