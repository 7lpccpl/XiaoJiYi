import { Capacitor, registerPlugin } from '@capacitor/core';

import type { AliceBackup } from '../domain/types';

interface SecureSessionPlugin {
  get(): Promise<{ token: string }>;
  set(options: { token: string }): Promise<void>;
  clear(): Promise<void>;
}

const secureSession = registerPlugin<SecureSessionPlugin>('AliceSecureSession');
const nativeAndroid = () => Capacitor.getPlatform() === 'android';

function isPrivateLanAddress(hostname: string): boolean {
  const octets = hostname.split('.').map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  return octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
}

export async function accountAuthHeaders(): Promise<Record<string, string>> {
  if (!nativeAndroid()) return {};
  const token = (await secureSession.get()).token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function modelCredentials(): RequestCredentials {
  return localStorage.getItem('alice-account-hint') ? 'include' : 'same-origin';
}

export interface AccountInfo { user_id: string; username: string; session_id: string }
export interface AccountDevice {
  id: string; device_name: string; created_at: number; last_seen: number; expires_at: number;
}
export interface CloudSnapshot { revision: number; backup: AliceBackup | null }

export class AccountApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function baseUrl(value: string): string {
  const normalized = value.trim().replace(/\/+$/, '');
  const parsed = new URL(normalized);
  const localHttp = parsed.protocol === 'http:' && (
    (import.meta.env.DEV && ['127.0.0.1', 'localhost'].includes(parsed.hostname)) ||
    isPrivateLanAddress(parsed.hostname)
  );
  if (parsed.protocol !== 'https:' && !localHttp) {
    throw new Error('网络同步只允许使用 HTTPS，或在可信局域网使用私有地址。');
  }
  return normalized;
}

async function request<T>(apiUrl: string, path: string, init?: RequestInit, accountPath = true): Promise<T> {
  const auth = await accountAuthHeaders();
  let response: Response;
  try {
    response = await fetch(`${baseUrl(apiUrl)}/api/v1/${accountPath ? 'account' : 'lan-sync'}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...auth,
        ...init?.headers,
      },
    });
  } catch {
    throw new Error('无法连接 小记忆私有服务器；本机数据仍可使用。');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'detail' in body
      ? String(body.detail) : '账号服务暂时不可用。';
    throw new AccountApiError(response.status, message);
  }
  return body as T;
}

export async function signIn(
  apiUrl: string,
  username: string,
  password: string,
  invite?: string,
): Promise<{ user_id: string; username: string }> {
  const device_name = nativeAndroid() ? 'Alice Android' : '小记忆网页版';
  const result = await request<{ user_id: string; username: string; token: string }>(
    apiUrl, invite ? '/register' : '/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, invite, device_name,
        client: nativeAndroid() ? 'android' : 'web' }),
    },
  );
  if (nativeAndroid()) await secureSession.set({ token: result.token });
  return result;
}

export async function signOut(apiUrl: string): Promise<void> {
  try {
    await request(apiUrl, '/logout', { method: 'POST' });
  } finally {
    if (nativeAndroid()) await secureSession.clear();
  }
}

export async function getAccount(apiUrl: string): Promise<AccountInfo | null> {
  try { return await request<AccountInfo>(apiUrl, '/me'); }
  catch (error) {
    if (error instanceof AccountApiError && error.status === 401) return null;
    throw error;
  }
}

export function getDevices(apiUrl: string): Promise<{
  current_session_id: string; devices: AccountDevice[];
}> {
  return request(apiUrl, '/devices');
}

export function revokeDevice(apiUrl: string, id: string): Promise<void> {
  return request(apiUrl, `/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getCloudSnapshot(apiUrl: string): Promise<CloudSnapshot> {
  return request(apiUrl, '/snapshot');
}

export function putCloudSnapshot(
  apiUrl: string, expectedRevision: number, backup: AliceBackup,
): Promise<{ revision: number }> {
  return request(apiUrl, '/snapshot', {
    method: 'PUT', body: JSON.stringify({ expected_revision: expectedRevision, backup }),
  });
}

export function getLanSnapshot(apiUrl: string): Promise<CloudSnapshot> {
  return request(apiUrl, '/snapshot', undefined, false);
}

export function putLanSnapshot(
  apiUrl: string, expectedRevision: number, backup: AliceBackup,
): Promise<{ revision: number }> {
  return request(apiUrl, '/snapshot', {
    method: 'PUT', body: JSON.stringify({ expected_revision: expectedRevision, backup }),
  }, false);
}
