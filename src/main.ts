import './ui/styles.css';
import { Capacitor } from '@capacitor/core';
import { App } from './game/App';

async function nativeSetup() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const [{ StatusBar }, { ScreenOrientation }] = await Promise.all([import('@capacitor/status-bar'), import('@capacitor/screen-orientation')]);
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.hide();
    await ScreenOrientation.lock({ orientation: 'landscape' });
  } catch (e) {
    console.warn('Native setup skipped', e);
  }
}

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch { return false; }
}

if (!webglAvailable()) {
  document.getElementById('ui')!.innerHTML = '<div class="screen solid" style="align-items:center;justify-content:center;text-align:center"><h2>WebGL 2 is required</h2><p>Update your browser or Android System WebView to play Apex Theater.</p></div>';
} else {
  nativeSetup();
  const app = new App();
  (window as any).__apex = app;
  if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
    addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW registration failed', e)));
  }
}
