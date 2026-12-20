import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '../db/database';
import { exportData, updatePreferences } from '../db/operations';
import { getLanSnapshot } from '../services/account-api';
import { SyncConflictError, syncNow } from '../services/sync-client';
import { isAndroidApp } from '../platform';

function countItems(value: Awaited<ReturnType<typeof exportData>> | null): number {
  if (!value) return 0;
  return value.tasks.length + value.calendarBlocks.length + value.executionRecords.length
    + value.messages.length + value.proposals.length + value.notes.length
    + (value.reminderReceipts?.length ?? 0) + (value.recurrencePlans?.length ?? 0);
}

export function LanSyncSection({ apiUrl }: { apiUrl: string }) {
  const android = isAndroidApp();
  const states = useLiveQuery(() => db.syncState.toArray(), []) ?? [];
  const [localCount, setLocalCount] = useState(0);
  const [sharedCount, setSharedCount] = useState(0);
  const [message, setMessage] = useState('');
  const [conflicts, setConflicts] = useState<SyncConflictError | null>(null);
  const [busy, setBusy] = useState(false);
  const [apiDraft, setApiDraft] = useState(apiUrl);
  const enabled = states.some((state) => state.id === 'lan-root' && state.enabled);

  useEffect(() => setApiDraft(apiUrl), [apiUrl]);

  async function saveApiAddress() {
    const value = apiDraft.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(value);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw new Error();
      }
      await updatePreferences({ apiBaseUrl: value });
      setMessage('API 地址已保存。');
    } catch {
      setMessage('请输入有效的 小记忆 API 地址，例如 http://192.168.1.102:8000。');
    }
  }

  async function synchronize(resolution?: 'local' | 'remote') {
    if (resolution && !window.confirm(
      `冲突项将保留${resolution === 'local' ? '本机' : '共享空间'}版本，其他内容仍会合并。继续前请确认已导出备份。`,
    )) return;
    setBusy(true); setMessage('');
    try {
      const result = await syncNow(apiUrl, true, resolution, db, 'lan');
      setConflicts(null);
      const [snapshot, local] = await Promise.all([getLanSnapshot(apiUrl), exportData()]);
      setSharedCount(countItems(snapshot.backup));
      setLocalCount(countItems(local));
      setMessage(result);
    } catch (error) {
      if (error instanceof SyncConflictError) setConflicts(error);
      setMessage(error instanceof Error ? error.message : '同步失败；本机内容没有被清除。');
    } finally { setBusy(false); }
  }

  return <section className="settings-section account-section">
    <div className="section-heading"><div>{!android && <span className="eyebrow">小记忆 0.2.0 · 局域网</span>}<h2>{android ? '设备同步' : '共享数据空间'}</h2>{android && <p className="muted">聊天与同步共用此地址</p>}</div></div>
    {android ? <details className="mobile-sync-disclosure"><summary>仅限可信 Wi-Fi · 连接未加密</summary><p>同一网络中的使用者可能访问全部任务、便签和聊天。只在可信的私人 Wi-Fi 使用，不要在公共网络开启。</p></details> : <><p className="muted">同一 Wi-Fi 下的 小记忆设备共用任务、日程、便签、聊天与周期计划。不需要账号、域名或 HTTPS 证书。</p><p className="muted"><strong>局域网共享：</strong>不加密网络流量；同一网络中的使用者可以访问全部数据。只在可信的私人 Wi-Fi 使用。</p></>}
    <div className="api-url-row">
      <input aria-label="共享空间地址" value={apiDraft} onChange={(event) => setApiDraft(event.target.value)} placeholder="http://192.168.1.102:8000" />
      <button className="button secondary" type="button" onClick={() => void saveApiAddress()}>保存地址</button>
    </div>
    <p>{android ? (enabled ? '已开启同步' : '未开启同步') : `本机 ${localCount || '待读取'} 项 · 共享空间 ${sharedCount || '待读取'} 项 · ${enabled ? '自动同步已开启' : '尚未启用'}`}</p>
    <div className="account-actions">
      <button className="button primary" type="button" disabled={busy} onClick={() => void synchronize()}>
        {enabled ? '立即同步' : '核对并开启同步'}
      </button>
    </div>
    {conflicts && <div className="account-conflicts" role="alert">
      <strong>有 {conflicts.conflicts.length} 项在两端都被修改，尚未覆盖。</strong>
      <p>{conflicts.conflicts.slice(0, 5).map((item) => `${item.table} · ${item.id}`).join('；')}</p>
      <div className="account-actions">
        <button className="button secondary" disabled={busy} onClick={() => void synchronize('local')}>冲突项保留本机</button>
        <button className="button secondary" disabled={busy} onClick={() => void synchronize('remote')}>冲突项保留共享空间</button>
      </div>
    </div>}
    {message && <p className="muted" role="status">{message}</p>}
  </section>;
}
