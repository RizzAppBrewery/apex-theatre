import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.rizzappbrewery.apextheater',
  appName: 'Apex Theater: Modern Arms',
  webDir: 'dist',
  backgroundColor: '#0B0F14',
  android: { allowMixedContent: false, captureInput: true, webContentsDebuggingEnabled: true },
  plugins: { StatusBar: { overlaysWebView: true, style: 'DARK', backgroundColor: '#00000000' } },
};
export default config;
