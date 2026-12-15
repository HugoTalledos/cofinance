/** Escapa texto para insertarlo en HTML (contenido y atributos entre comillas dobles). */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Cabeceras de la página de consentimiento: sin caché y sin poder incrustarla en un iframe. */
export const CONSENT_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer'
}

/** Página que el usuario ve antes de ir a Google: quién pide acceso y a dónde vuelve. */
export function renderConsentPage({ clientName, redirectHost, googleUrl }: {
  clientName: string
  redirectHost: string
  googleUrl: string
}): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cofinance: autorizar acceso</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 28rem; margin: 3rem auto; padding: 0 1rem; color: #1f2937; line-height: 1.5; }
  .aviso { background: #fef3c7; border: 1px solid #f59e0b; border-radius: .5rem; padding: .75rem 1rem; }
  a.boton { display: inline-block; margin-top: 1rem; background: #1d4ed8; color: #fff; padding: .6rem 1.2rem; border-radius: .5rem; text-decoration: none; }
  code { word-break: break-all; }
</style>
</head>
<body>
<h1>Autorizar acceso a Cofinance</h1>
<p>La aplicación <strong>${escapeHtml(clientName)}</strong> pide conectarse.</p>
<p>Al terminar volverás a <code>${escapeHtml(redirectHost)}</code>.</p>
<p class="aviso">Vas a dar acceso de solo lectura a los datos financieros del hogar.</p>
<p>Si no iniciaste esta conexión, cierra esta página.</p>
<a class="boton" href="${escapeHtml(googleUrl)}">Continuar con Google</a>
</body>
</html>
`
}
