# @cofinance/mcp

Servidor MCP de solo lectura para analizar las finanzas del hogar desde claude.ai (connector personalizado). Lee Firestore a través de `@cofinance/core` con la identidad `mcp-reader` y se despliega en Cloud Run. Autenticación: OAuth con inicio de sesión de Google y lista de correos autorizados.

## Variables de entorno

| Variable | Obligatoria | Descripción |
|----------|-------------|-------------|
| `TZ` | Sí | Debe ser `America/Bogota`; con otro valor el servidor no arranca. |
| `NODE_ENV` | En Cloud Run | `production` es obligatorio en Cloud Run (el Dockerfile ya lo fija): bloquea `MCP_DEV_NO_AUTH` y evita que Express devuelva stack traces. |
| `PORT` | No | Por defecto `8787`. Cloud Run lo inyecta. |
| `PUBLIC_BASE_URL` | Sí (salvo `MCP_DEV_NO_AUTH=1`) | URL pública del servicio, p. ej. `https://mcp.example.com`. |
| `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` | Sí | Mismos valores que `NUXT_PUBLIC_FIREBASE_*` de la app. |
| `ALLOWED_EMAILS` | Sí (salvo `MCP_DEV_NO_AUTH=1`) | Correos autorizados separados por comas (sin distinguir mayúsculas; exige `email_verified`). |
| `ALLOWED_REDIRECT_URIS` | No | `redirect_uris` aceptados al registrar clientes OAuth, separados por comas. Por defecto `https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback`. Solo cámbiala si Claude cambia sus URLs de callback o si usas otro cliente MCP (p. ej. el Inspector). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sí (salvo `MCP_DEV_NO_AUTH=1`) | Cliente OAuth web de Google. |
| `MCP_TOKEN_SECRET` | Sí (salvo `MCP_DEV_NO_AUTH=1`) | Clave HMAC de los hashes de tokens, mínimo 32 caracteres. Rotarla revoca todos los tokens. |
| `MCP_DEV_NO_AUTH` | No | `1` desactiva OAuth. Solo desarrollo local; con `NODE_ENV=production` el servidor se niega a arrancar. |
| `FIRESTORE_EMULATOR_HOST_CLIENT` | No | Host del emulador de Firestore (p. ej. `localhost:8080`). Solo se admite con `MCP_DEV_NO_AUTH=1`. |

Hay una plantilla en `.env.example`. En local, `main.ts` carga `.env` desde el directorio de trabajo.

## Desarrollo local

Con el emulador de Firestore (solo funciona con `MCP_DEV_NO_AUTH=1`; el servidor de desarrollo escucha en `127.0.0.1`):

```bash
npm run emulators          # emulador de Firestore (puerto 8080)
npm run emulators:seed     # datos de prueba
cp apps/mcp/.env.example apps/mcp/.env   # completar FIREBASE_*, descomentar MCP_DEV_NO_AUTH=1 y FIRESTORE_EMULATOR_HOST_CLIENT
npm run dev:mcp            # carga apps/mcp/.env (npm ejecuta el script con cwd en apps/mcp)
npx @modelcontextprotocol/inspector   # URL: http://127.0.0.1:8787/mcp (Streamable HTTP)
```

Comandos útiles desde la raíz: `npm run test:mcp`, `npm run build:mcp`, `npm run typecheck -w apps/mcp`.

## Build e imagen

`build.mjs` (esbuild) genera `dist/main.js` en ESM, empaqueta `@cofinance/core` y deja el resto de dependencias externas. La imagen (`apps/mcp/Dockerfile`) se construye desde la raíz del monorepo y corre como el usuario `node` (no root).

En producción la imagen la construye **Cloud Build** en servidores de Google (`apps/mcp/cloudbuild.yaml`): no necesitas Docker en tu máquina y la imagen sale en `linux/amd64`, la arquitectura que exige Cloud Run. `.gcloudignore` (raíz) evita subir `node_modules`, `apps/mobile/android` y los `.env`; `.dockerignore` hace lo mismo dentro de la imagen.

Docker local es opcional, solo para probar la imagen en tu máquina:

```bash
docker build -f apps/mcp/Dockerfile -t cofinance-mcp .
```

## Despliegue en Cloud Run (con Cloud Build)

Todos los comandos se ejecutan desde la raíz del monorepo. Define antes estas variables en tu terminal:

```bash
PROJECT_ID=...        # tu proyecto de Firebase / Google Cloud
REGION=us-east1       # región de Cloud Run y Artifact Registry
REPO=cofinance        # repositorio de imágenes en Artifact Registry
SA=cofinance-mcp@$PROJECT_ID.iam.gserviceaccount.com
IMAGE=$REGION-docker.pkg.dev/$PROJECT_ID/$REPO/cofinance-mcp:latest
```

### Costos

Para uso personal todo debería quedar en el plan gratuito o en centavos: Cloud Build regala 2.500 minutos de build al mes (cada build tarda unos minutos), Artifact Registry 0,5 GB de almacenamiento (la política de limpieza de abajo conserva solo las 2 últimas imágenes) y Cloud Run se apaga cuando nadie lo usa. Todo requiere una cuenta de facturación vinculada al proyecto (plan Blaze en Firebase). Revisa las páginas de precios de Google antes de activar y crea una alerta de presupuesto:

```bash
gcloud billing budgets create --billing-account=TU_CUENTA_DE_FACTURACION \
  --display-name="cofinance-mcp" --budget-amount=5USD \
  --threshold-rule=percent=0.5 --threshold-rule=percent=1.0
```

### 1. Prerrequisitos (una sola vez)

1. **Cliente OAuth web de Google** (APIs y servicios, Credenciales) con la URI de redirección autorizada `${PUBLIC_BASE_URL}/oauth/google/callback`.
2. **Secretos** en Secret Manager: `GOOGLE_CLIENT_SECRET` y `MCP_TOKEN_SECRET` (mínimo 32 caracteres aleatorios).
3. **APIs y cuenta de servicio dedicada** (no uses la cuenta por defecto de Compute):

```bash
gcloud services enable cloudbuild.googleapis.com artifactregistry.googleapis.com \
  run.googleapis.com iamcredentials.googleapis.com secretmanager.googleapis.com --project=$PROJECT_ID
gcloud iam service-accounts create cofinance-mcp --project=$PROJECT_ID

# Token Creator sobre sí misma (para createCustomToken)
gcloud iam service-accounts add-iam-policy-binding $SA \
  --member=serviceAccount:$SA --role=roles/iam.serviceAccountTokenCreator --project=$PROJECT_ID

# Firestore (colecciones mcp_oauth_*)
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member=serviceAccount:$SA --role=roles/datastore.user

# Acceso a los secretos de Secret Manager
for s in GOOGLE_CLIENT_SECRET MCP_TOKEN_SECRET; do
  gcloud secrets add-iam-policy-binding $s \
    --member=serviceAccount:$SA --role=roles/secretmanager.secretAccessor --project=$PROJECT_ID
done
```

   > **No descargues una llave JSON de la cuenta de servicio.** Cloud Run le entrega las credenciales al contenedor automáticamente gracias a `--service-account`, y el código las toma solo (credenciales por defecto de `firebase-admin`). Una llave JSON solo sirve para usar la cuenta fuera de Google y es un secreto permanente: si se filtra, permite leer tus finanzas.

   > **Advertencia sobre la API key de Firebase.** El servidor llama a `signInWithCustomToken` desde Node, que no envía cabecera `Referer`. Si `FIREBASE_API_KEY` está restringida a referrers HTTP o a apps Android, el servidor falla al arrancar. Permite en esa clave la API *Identity Toolkit* y la API *Token Service*, o usa una clave aparte restringida por API (sin restricción de referrer).

4. **Repositorio de imágenes con limpieza automática** (conserva las 2 últimas imágenes, borra el resto):

```bash
gcloud artifacts repositories create $REPO --repository-format=docker \
  --location=$REGION --project=$PROJECT_ID
gcloud artifacts repositories set-cleanup-policies $REPO --location=$REGION \
  --policy=apps/mcp/artifact-cleanup-policy.json --no-dry-run --project=$PROJECT_ID
```

5. **TTL de Firestore** en el campo `expireAt` de las colecciones OAuth; sin esto las entradas vencidas nunca se borran. Se incluye también `mcp_oauth_clients` por si más adelante se le agrega `expireAt` (hoy el servidor solo lo escribe en `pending`, `codes` y `tokens`; los clientes registrados no vencen):

```bash
for c in mcp_oauth_pending mcp_oauth_codes mcp_oauth_tokens mcp_oauth_clients; do
  gcloud firestore fields ttls update expireAt --collection-group=$c --enable-ttl --project=$PROJECT_ID
done
```

### 2. Construir la imagen (en cada despliegue)

```bash
gcloud builds submit --config apps/mcp/cloudbuild.yaml \
  --substitutions=_REGION=$REGION,_REPO=$REPO --project=$PROJECT_ID .
```

Si el build falla al subir la imagen por permisos, la cuenta con la que corre Cloud Build necesita `roles/artifactregistry.writer` y `roles/logging.logWriter` (el mensaje de error indica qué cuenta es).

### 3. Desplegar en Cloud Run (en cada despliegue)

```bash
gcloud run deploy cofinance-mcp \
  --image $IMAGE \
  --region $REGION \
  --service-account $SA \
  --allow-unauthenticated \
  --project $PROJECT_ID \
  --set-env-vars "TZ=America/Bogota,NODE_ENV=production,PUBLIC_BASE_URL=https://mcp.example.com,ALLOWED_EMAILS=tu@correo.com,GOOGLE_CLIENT_ID=...,FIREBASE_API_KEY=...,FIREBASE_AUTH_DOMAIN=...,FIREBASE_PROJECT_ID=...,FIREBASE_APP_ID=..." \
  --set-secrets "GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET:latest,MCP_TOKEN_SECRET=MCP_TOKEN_SECRET:latest"
```

Notas:

- `--allow-unauthenticated` es necesario porque Claude se conecta desde internet; el acceso lo controla OAuth más `ALLOWED_EMAILS`.
- `NODE_ENV=production` es obligatorio.
- Con la autenticación activa (sin `MCP_DEV_NO_AUTH`) el servidor usa `trust proxy` de 1 salto (Cloud Run directo). Si pones un balanceador externo delante, hay que revisarlo en `src/app.ts`.
- `PUBLIC_BASE_URL` debe coincidir con la URL real del servicio. La primera vez: despliega, copia la URL que te da Cloud Run, actualiza `PUBLIC_BASE_URL` y la URI de redirección del cliente OAuth de Google, y vuelve a desplegar (el paso 3 basta; no hace falta reconstruir la imagen).
- La primera consulta tras un rato sin uso tarda unos segundos más (arranque en frío): Cloud Run apaga el servicio cuando no hay tráfico.

### Reglas de Firestore (recomendación)

El servidor lee con la identidad de uid `mcp-reader` y custom claim `role: 'mcp-reader'`. Las reglas no están versionadas en este repo, así que hay que revisarlas en la consola de Firebase: deben permitir leer a esa identidad. Recomendación (la aplicas tú) para que además nunca pueda escribir; ajusta a las colecciones y reglas que ya tengas:

```
match /databases/{database}/documents {
  function isMcpReader() {
    return request.auth != null
      && request.auth.uid == 'mcp-reader'
      && request.auth.token.role == 'mcp-reader';
  }

  // Lectura para el conector MCP (suma a tus reglas de lectura actuales)
  match /{document=**} {
    allow read: if isMcpReader();
  }
}
// Las reglas son aditivas: no escribas ninguna regla `allow write` que acepte a
// esta identidad. Si alguna regla de escritura existente es amplia (p. ej. solo
// `request.auth != null`), agrégale `&& request.auth.token.role != 'mcp-reader'`.
```

Las colecciones `mcp_oauth_*` se escriben solo con el Admin SDK (que ignora las reglas), por lo que no necesitan acceso de cliente.

## Agregar el connector en claude.ai

Configuración, Connectors, Agregar connector personalizado, URL `${PUBLIC_BASE_URL}/mcp`.

Al conectar verás la página "Autorizar acceso a Cofinance", que indica qué aplicación pide acceso, a qué dominio volverás y que se da acceso de solo lectura a los datos financieros del hogar. Si tú iniciaste la conexión, pulsa "Continuar con Google" e inicia sesión con un correo de `ALLOWED_EMAILS`; si no la iniciaste, cierra la página.

## Llenar `creditLimit` de las tarjetas

El cupo de cada tarjeta no se edita en la app. En la consola de Firebase, Firestore, colección `credit_cards`, abre el documento de la tarjeta y agrega el campo `creditLimit` de tipo number con el cupo en pesos enteros (COP), p. ej. `5000000`. Que la tarjeta esté configurada depende de `openingBalance` y `trackingStartDate`, no del cupo: sin `creditLimit` solo quedan en `null` `creditLimit`, `availableCredit` y `utilizationPct`, y la deuda se sigue reportando. Si no hay cupo, omite el campo en lugar de poner `0`. El cupo y la deuda de tarjetas nunca se suman al efectivo disponible ni al neto.
