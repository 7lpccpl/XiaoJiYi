import { AliceDatabase, db, defaultPreferences } from '../db/database';
import { applySyncedBackup, exportData } from '../db/operations';
import type { AliceBackup } from '../domain/types';
import { mergeBackups, normalizeSyncBackup, restoreDevicePreferences, syncedTables, type SyncConflict } from '../domain/sync';
import { getAccount, getCloudSnapshot, getLanSnapshot, putCloudSnapshot, putLanSnapshot } from './account-api';

export class SyncConflictError extends Error {
  constructor(readonly conflicts: SyncConflict[]) {
    super(`本机与云端同时修改了 ${conflicts.length} 项内容。请先选择保留哪一端的修改。`);
  }
}

let running: Promise<string> | null = null;

function dataSignature(backup: AliceBackup): string {
  return JSON.stringify(syncedTables.map((table) => backup[table]));
}

async function performSync(
  apiUrl: string,
  activate: boolean,
  resolution?: 'local' | 'remote',
  database: AliceDatabase = db,
): Promise<string> {
  const bindings = await database.syncState.toArray();
  if (new URL(apiUrl).pathname.replace(/\/$/, '').endsWith('/lan')) {
    if (bindings.length) {
      throw new Error('此设备仍绑定账号同步。请先在设置中解除绑定，再使用局域网共享同步。');
    }
    return performLanSync(apiUrl, activate, resolution, database);
  }
  const account = await getAccount(apiUrl);
  if (!account) {
    if (bindings[0]?.enabled) await database.syncState.update(bindings[0].id, { locked: true });
    throw new Error('云端登录已失效；本机副本已锁定，请重新登录。');
  }
  if (bindings.some((item) => item.id !== account.user_id)) {
    throw new Error('本机数据已绑定其他账号。请先导出备份，再清理本机绑定，不能直接混合两个账号。');
  }
  const state = bindings[0];
  if (state?.locked) throw new Error('本机账号已退出，请先重新登录。');
  if (!activate && !state?.enabled) return '尚未启用同步，本机数据未上传。';
  const original = await exportData(database);
  const local = normalizeSyncBackup(original);
  const cloud = await getCloudSnapshot(apiUrl);
  if (state && cloud.revision < state.revision) {
    throw new Error('云端版本倒退，可能恢复了旧备份；已暂停同步，避免覆盖本机数据。');
  }
  const remote = cloud.backup ? normalizeSyncBackup(cloud.backup) : null;
  const factorySettings = JSON.stringify(local.preferences) === JSON.stringify(
    normalizeSyncBackup({ ...original, preferences: [defaultPreferences] }).preferences,
  );
  // A fresh device's factory settings must not compete with account settings.
  const mergeLocal = (!state || !state.backup) && remote && factorySettings
    ? { ...local, preferences: [] } : local;
  const merged = mergeBackups(state?.backup ?? null, mergeLocal, remote, resolution);
  if (merged.conflicts.length && !resolution) throw new SyncConflictError(merged.conflicts);
  const latest = await exportData(database);
  if (dataSignature(normalizeSyncBackup(latest)) !== dataSignature(local)) {
    throw new Error('同步期间本机内容发生变化，请重试；没有内容被覆盖。');
  }
  let revision = cloud.revision;
  if (!remote || dataSignature(merged.backup) !== dataSignature(remote)) {
    revision = (await putCloudSnapshot(apiUrl, cloud.revision, merged.backup)).revision;
  }
  // A server write may have completed; never replace a newer local edit.
  const finalCheck = await exportData(database);
  if (dataSignature(normalizeSyncBackup(finalCheck)) !== dataSignature(local)) {
    throw new Error('云端已接收此前的修改，但本机又有新编辑。请重新同步，必要时处理冲突。');
  }
  await applySyncedBackup(
    restoreDevicePreferences(merged.backup, original),
    account.user_id, revision, merged.backup, database, original,
  );
  return `同步完成：云端版本 ${revision}。`;
}

async function performLanSync(
  apiUrl: string,
  activate: boolean,
  resolution: 'local' | 'remote' | undefined,
  database: AliceDatabase,
): Promise<string> {
  const original = await exportData(database);
  const local = normalizeSyncBackup(original);
  const cloud = await getLanSnapshot(apiUrl);
  const state = await database.syncState.get('lan-root');
  if (state?.locked) throw new Error('此设备已暂停局域网同步。');
  if (!activate && !state?.enabled) return '尚未启用局域网同步，本机数据未上传。';
  if (state && cloud.revision < state.revision) {
    throw new Error('局域网共享版本倒退，已暂停同步以保护本机数据。');
  }
  const remote = cloud.backup ? normalizeSyncBackup(cloud.backup) : null;
  const factorySettings = JSON.stringify(local.preferences) === JSON.stringify(
    normalizeSyncBackup({ ...original, preferences: [defaultPreferences] }).preferences,
  );
  const mergeLocal = (!state || !state.backup) && remote && factorySettings
    ? { ...local, preferences: [] } : local;
  const merged = mergeBackups(state?.backup ?? null, mergeLocal, remote, resolution);
  if (merged.conflicts.length && !resolution) throw new SyncConflictError(merged.conflicts);
  const latest = await exportData(database);
  if (dataSignature(normalizeSyncBackup(latest)) !== dataSignature(local)) {
    throw new Error('同步期间本机内容发生变化，请重试；没有内容被覆盖。');
  }
  let revision = cloud.revision;
  if (!remote || dataSignature(merged.backup) !== dataSignature(remote)) {
    revision = (await putLanSnapshot(apiUrl, cloud.revision, merged.backup)).revision;
  }
  const finalCheck = await exportData(database);
  if (dataSignature(normalizeSyncBackup(finalCheck)) !== dataSignature(local)) {
    throw new Error('共享空间已接收此前的修改，但本机又有新编辑。请重新同步。');
  }
  await applySyncedBackup(
    restoreDevicePreferences(merged.backup, original),
    'lan-root', revision, merged.backup, database, original,
  );
  return `局域网同步完成：共享版本 ${revision}。`;
}

export function syncNow(
  apiUrl: string,
  activate = false,
  resolution?: 'local' | 'remote',
  database: AliceDatabase = db,
  mode?: 'account' | 'lan',
): Promise<string> {
  if (running) return running;
  running = (async () => {
    const states = await database.syncState.toArray();
    if (mode === 'lan' || (mode !== 'account' && states.some((state) => state.id === 'lan-root'))) {
      return performLanSync(apiUrl, activate, resolution, database);
    }
    return performSync(apiUrl, activate, resolution, database);
  })().finally(() => { running = null; });
  return running;
}
