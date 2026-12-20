import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.alice.assistant',
  appName: '小记忆',
  webDir: 'apps/web/dist',
  bundledWebRuntime: false,
  android: {
    backgroundColor: '#f6f2ea',
    // The bundled app uses https://localhost, while trusted LAN sync uses an HTTP private IP.
    // Keep the app origin unchanged so existing Android IndexedDB data remains available.
    allowMixedContent: true,
  },
};

export default config;
