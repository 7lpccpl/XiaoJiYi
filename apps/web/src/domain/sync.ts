import type { AliceBackup, UserPreferences } from './types';

export const syncedTables = [
  'tasks', 'calendarBlocks', 'executionRecords', 'messages', 'proposals',
  'notes', 'reminderReceipts', 'recurrencePlans', 'preferences',
] as const satisfies ReadonlyArray<keyof AliceBackup>;

export type SyncedTable = typeof syncedTables[number];
export interface SyncConflict { table: SyncedTable; id: string }
export interface MergeResult { backup: AliceBackup; conflicts: SyncConflict[] }

type RecordItem = { id: string };

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function rows(backup: AliceBackup | null, table: SyncedTable): Map<string, RecordItem> {
  return new Map(((backup?.[table] ?? []) as RecordItem[]).map((item) => [item.id, item]));
}

export function normalizeSyncBackup(backup: AliceBackup): AliceBackup {
  return {
    ...backup,
    preferences: backup.preferences.map((item) => {
      const copy: Partial<UserPreferences> = { ...item };
      delete copy.apiBaseUrl;
      delete copy.developerModeEnabled;
      return copy as UserPreferences;
    }),
  };
}

export function mergeBackups(
  base: AliceBackup | null,
  local: AliceBackup,
  remote: AliceBackup | null,
  resolution?: 'local' | 'remote',
): MergeResult {
  const merged = { ...local, exportedAt: new Date().toISOString() } as AliceBackup;
  const conflicts: SyncConflict[] = [];
  for (const table of syncedTables) {
    const oldRows = rows(base, table);
    const localRows = rows(local, table);
    const remoteRows = rows(remote, table);
    const ids = new Set([...oldRows.keys(), ...localRows.keys(), ...remoteRows.keys()]);
    const combined: RecordItem[] = [];
    for (const id of ids) {
      const before = oldRows.get(id);
      const here = localRows.get(id);
      const there = remoteRows.get(id);
      const localChanged = !same(before, here);
      const remoteChanged = !same(before, there);
      let chosen: RecordItem | undefined;
      if (localChanged && remoteChanged && !same(here, there)) {
        conflicts.push({ table, id });
        chosen = resolution === 'remote' ? there : here;
      } else {
        chosen = remoteChanged ? there : here;
      }
      if (chosen) combined.push(chosen);
    }
    (merged as unknown as Record<string, unknown>)[table] = combined;
  }
  return { backup: merged, conflicts };
}

export function restoreDevicePreferences(backup: AliceBackup, current: AliceBackup): AliceBackup {
  const device = current.preferences[0];
  return {
    ...backup,
    preferences: backup.preferences.map((item) => ({
      ...item,
      apiBaseUrl: device?.apiBaseUrl ?? item.apiBaseUrl,
      developerModeEnabled: device?.developerModeEnabled ?? false,
    })),
  };
}
