import type { CapacitorConfig } from '@capacitor/cli';

// Con el emulador de Firestore (http) el WebView (https) bloquearía la conexión
const useEmulator = Boolean(process.env.NUXT_PUBLIC_FIRESTORE_EMULATOR_HOST);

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
