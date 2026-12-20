import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearRelayKey, getRelayKey, isRelayKeyPersistent, saveRelayKey, setRelayKeyPersistence } from './relay-session';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  });
});

afterEach(() => { clearRelayKey(); vi.unstubAllGlobals(); });

describe('中转站密钥的设备级保存', () => {
  it('默认保存在当前设备，重新进入页面仍可读取', () => {
    saveRelayKey('  sample-secret  ');
    expect(getRelayKey()).toBe('sample-secret');
    expect(isRelayKeyPersistent()).toBe(true);
    expect(sessionStorage.getItem('alice-relay-api-key')).toBeNull();
    expect(localStorage.getItem('alice-relay-api-key')).toBe('sample-secret');
  });

  it('可改为仅本次会话，并能完整清除', () => {
    saveRelayKey('sample-secret');
    setRelayKeyPersistence(false);
    expect(isRelayKeyPersistent()).toBe(false);
    expect(getRelayKey()).toBe('sample-secret');
    clearRelayKey();
    expect(getRelayKey()).toBe('');
  });
});
