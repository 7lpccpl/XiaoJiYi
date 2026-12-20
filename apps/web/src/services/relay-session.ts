const KEY = 'alice-relay-api-key';

export function getRelayKey(): string {
  return sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY) ?? '';
}

export function isRelayKeyPersistent(): boolean {
  return Boolean(localStorage.getItem(KEY));
}

export function saveRelayKey(value: string, rememberOnDevice = true): void {
  const normalized = value.trim();
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
  if (!normalized) return;
  if (rememberOnDevice) localStorage.setItem(KEY, normalized);
  else sessionStorage.setItem(KEY, normalized);
}

export function setRelayKeyPersistence(rememberOnDevice: boolean): void {
  saveRelayKey(getRelayKey(), rememberOnDevice);
}

export function clearRelayKey(): void {
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
}
