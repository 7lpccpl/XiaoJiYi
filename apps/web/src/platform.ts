import { Capacitor } from '@capacitor/core';

/** Keep the Android presentation separate from the desktop web layout. */
export function isAndroidApp(): boolean {
  return Capacitor.getPlatform() === 'android'
    || (import.meta.env.DEV && window.localStorage.getItem('alice:android-preview') === '1');
}
