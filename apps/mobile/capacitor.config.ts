import type { CapacitorConfig } from '@capacitor/cli';

const EMULATOR_KEY = 'NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST';

// El CLI de Capacitor no carga .env (solo Nuxt): process.env primero, luego apps/mobile/.env.
// Se lee únicamente esta clave; un .env ausente se tolera.
// Sin imports de módulos: el CLI transpila este archivo a CJS dentro de un paquete "type": "module"
const readEmulatorHost = (): string => {
  if (process.env[EMULATOR_KEY]) return process.env[EMULATOR_KEY] as string;
  try {
    const fs = process.getBuiltinModule('node:fs');
    const path = process.getBuiltinModule('node:path');
    // El CLI se ejecuta con cwd = apps/mobile, donde vive el .env
    const line = fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8')
      .split('\n')
      .find((l) => l.startsWith(`${EMULATOR_KEY}=`));
    return line?.slice(EMULATOR_KEY.length + 1).trim().replace(/^["']|["']$/g, '') ?? '';
  } catch {
    return '';
  }
};

// Con el emulador de Firestore (http) el WebView (https) bloquearía la conexión
const useEmulator = Boolean(readEmulatorHost());

const config: CapacitorConfig = {
  appId: 'com.cofinance.app',
  appName: 'cofinance',
  webDir: '.output/public',
  ...(useEmulator ? { android: { allowMixedContent: true }, server: { cleartext: true } } : {}),
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com']
    }
  }
};

export default config;
