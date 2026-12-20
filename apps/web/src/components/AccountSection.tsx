import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '../db/database';
import { clearAllData, exportData, updatePreferences } from '../db/operations';
import { getAccount, getCloudSnapshot, getDevices, revokeDevice, signIn, signOut,
  type AccountDevice, type AccountInfo } from '../services/account-api';
import { SyncConflictError, syncNow } from '../services/sync-client';

function countContent(value: Awaited<ReturnType<typeof exportData>> | null): number {
  if (!value) return 0;
  return value.tasks.length + value.calendarBlocks.length + value.executionRecords.length
    + value.messages.length + value.proposals.length + value.notes.length
    + (value.reminderReceipts?.length ?? 0) + (value.recurrencePlans?.length ?? 0);
}

export function AccountSection({ apiUrl }: { apiUrl: string }) {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [devices, setDevices] = useState<AccountDevice[]>([]);
  const syncStates = useLiveQuery(() => db.syncState.toArray(), []) ?? [];
  const bound = syncStates.some((state) => state.enabled);
  const hasBinding = syncStates.length > 0;
  const [serverUrl, setServerUrl] = useState(apiUrl);
  const [localCount, setLocalCount] = useState(0);
  const [cloudCount, setCloudCount] = useState(0);
  const [message, setMessage] = useState('');
  const [conflicts, setConflicts] = useState<SyncConflictError | null>(null);
  const [busy, setBusy] = useState(false);
  const [backupPrepared, setBackupPrepared] = useState(false);

  useEffect(() => {
    setServerUrl(apiUrl);
    let active = true;
    void (async () => {
      const [states, local] = await Promise.all([db.syncState.toArray(), exportData()]);
      if (!active) return;
      setLocalCount(countContent(local));
      if (!states.length && !localStorage.getItem('alice-account-hint')) return;
      const user = await getAccount(apiUrl);
      if (!active) return;
      setAccount(user);
      if (user) {
        const [cloud, activeDevices] = await Promise.all([
          getCloudSnapshot(apiUrl), getDevices(apiUrl),
        ]);
        if (active) {
          setCloudCount(countContent(cloud.backup));
          setDevices(activeDevices.devices);
        }
      }
    })().catch((error: unknown) => {
      if (active && localStorage.getItem('alice-account-hint')) {
        setMessage(error instanceof Error ? error.message : '无法读取账号状态。');
      }
    });
    return () => { active = false; };
  }, [apiUrl]);

  async function saveServerUrl() {
    if (hasBinding) {
      setMessage('此设备已有账号绑定。更换服务器前请先导出备份并解除原绑定。');
      return;
    }
    let parsed: URL;
    try { parsed = new URL(serverUrl.trim()); }
    catch { setMessage('请填写有效的私有云地址。'); return; }
    const localDev = import.meta.env.DEV && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
    if ((parsed.protocol !== 'https:' && !(localDev && parsed.protocol === 'http:')) ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
      setMessage('私有云必须使用 HTTPS；仅本机开发地址可使用 HTTP。');
      return;
    }
    await updatePreferences({ apiBaseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, '') });
    setMessage('私有云地址已保存在当前设备。');
  }

  async function authenticate(register: boolean) {
    setBusy(true); setMessage('');
    try {
      const signedIn = await signIn(apiUrl, username, password, register ? invite : undefined);
      localStorage.setItem('alice-account-hint', '1');
      const states = await db.syncState.toArray();
      if (states.some((state) => state.id !== signedIn.user_id)) {
        await signOut(apiUrl);
        localStorage.removeItem('alice-account-hint');
        throw new Error('本机已绑定其他账号。请先导出备份并清理本机绑定，不能混用数据。');
      }
      const user = await getAccount(apiUrl);
      if (user) await db.syncState.update(user.user_id, { locked: false });
      setAccount(user);
      const cloud = await getCloudSnapshot(apiUrl);
      setCloudCount(countContent(cloud.backup));
      setDevices((await getDevices(apiUrl)).devices);
      setPassword(''); setInvite('');
      setMessage('已登录。请核对两端数据数量，再决定是否开始同步。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '登录失败。');
    } finally { setBusy(false); }
  }

  async function synchronize(resolution?: 'local' | 'remote') {
    if (resolution && !window.confirm(
      `将让${resolution === 'local' ? '本机' : '云端'}版本覆盖冲突项；非冲突项仍会合并。请确认已经导出备份。`,
    )) return;
    setBusy(true); setMessage('');
    try {
      const result = await syncNow(apiUrl, true, resolution);
      setConflicts(null); setMessage(result);
      const [cloud, local] = await Promise.all([getCloudSnapshot(apiUrl), exportData()]);
      setCloudCount(countContent(cloud.backup)); setLocalCount(countContent(local));
    } catch (error) {
      if (error instanceof SyncConflictError) setConflicts(error);
      setMessage(error instanceof Error ? error.message : '同步失败；本机数据没有被清除。');
    } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    try {
      await signOut(apiUrl);
      localStorage.removeItem('alice-account-hint');
      if (account) await db.syncState.update(account.user_id, { locked: true });
      setAccount(null); setDevices([]);
      setMessage('已退出云端账号。本机离线副本仍保留在此设备。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '退出失败。');
    } finally { setBusy(false); }
  }

  async function revoke(id: string) {
    if (!window.confirm('确定撤销这台设备的登录状态？')) return;
    try {
      await revokeDevice(apiUrl, id);
      if (id === account?.session_id) {
        if (account) await db.syncState.update(account.user_id, { locked: true });
        setAccount(null); setDevices([]);
      }
      else setDevices((items) => items.filter((item) => item.id !== id));
      setMessage('设备会话已撤销。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '撤销失败。');
    }
  }

  async function downloadAccountBackup() {
    const backup = await exportData();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `alice-before-unbind-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setBackupPrepared(true);
    setMessage('已发起备份下载。请确认文件已保存后再解除绑定。');
  }

  async function unbind() {
    if (!account || !backupPrepared || !window.confirm(
      '将退出账号并清空此设备上的 小记忆数据；云端数据保留。请确认备份文件已保存。',
    )) return;
    setBusy(true);
    try {
      await db.syncState.update(account.user_id, { locked: true });
      await signOut(apiUrl);
      await clearAllData();
      await db.syncState.clear();
      localStorage.removeItem('alice-account-hint');
      setAccount(null); setDevices([]); setBackupPrepared(false);
      setMessage('本机账号绑定与本机数据已清理；云端副本保留。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '解除绑定失败，本机数据尚未清理。');
    } finally { setBusy(false); }
  }

  return <section className="settings-section account-section">
    <div className="section-heading"><div><span className="eyebrow">小记忆 0.2.0</span><h2>私有云账号</h2></div></div>
    <p className="muted">账号绑定后，任务、日程、便签、聊天和周期计划可在电脑与安卓之间同步。首次同步需要你主动确认；未登录时不会上传。</p>
    <div className="account-server"><label className="setting-field"><span>私有云地址</span><input value={serverUrl} inputMode="url" autoComplete="url" onChange={(event) => setServerUrl(event.target.value)} placeholder="https://alice.example.com" /></label><button className="button secondary" type="button" disabled={busy || hasBinding} onClick={() => void saveServerUrl()}>保存地址</button></div>
    {!account ? <div className="account-form">
      <label className="setting-field"><span>用户名</span><input value={username} autoComplete="username" onChange={(event) => setUsername(event.target.value)} /></label>
      <label className="setting-field"><span>密码</span><input type="password" value={password} autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} /></label>
      <label className="setting-field"><span>邀请码（仅首次注册填写）</span><input value={invite} onChange={(event) => setInvite(event.target.value)} /></label>
      <div className="account-actions"><button className="button primary" type="button" disabled={busy} onClick={() => void authenticate(false)}>登录</button><button className="button secondary" type="button" disabled={busy || !invite.trim()} onClick={() => void authenticate(true)}>凭邀请码注册</button></div>
    </div> : <>
      <p>当前账号：<strong>{account.username}</strong> · 本机 {localCount} 项 / 云端 {cloudCount} 项</p>
      <p className="muted">{bound ? '自动同步已启用。' : '尚未绑定同步。本机内容仍只在本设备。'}首次合并前请先在下方导出 JSON 备份。</p>
      <div className="account-actions"><button className="button primary" disabled={busy} type="button" onClick={() => void synchronize()}>{bound ? '立即同步' : '核对后合并并开启同步'}</button><button className="button secondary" disabled={busy} type="button" onClick={() => void logout()}>退出账号</button></div>
      {hasBinding && <div className="account-actions"><button className="button ghost small" type="button" onClick={() => void downloadAccountBackup()}>导出解绑前备份</button><button className="button ghost small" type="button" disabled={busy || !backupPrepared} onClick={() => void unbind()}>解除本机绑定</button></div>}
      {conflicts && <div className="account-conflicts" role="alert"><strong>有 {conflicts.conflicts.length} 项修改冲突，未自动覆盖。</strong><p>{conflicts.conflicts.slice(0, 5).map((item) => `${item.table} · ${item.id}`).join('；')}</p><div className="account-actions"><button className="button secondary" disabled={busy} onClick={() => void synchronize('local')}>冲突项保留本机</button><button className="button secondary" disabled={busy} onClick={() => void synchronize('remote')}>冲突项保留云端</button></div></div>}
      <div className="account-devices"><strong>已登录设备</strong>{devices.map((item) => <div className="account-device" key={item.id}><span>{item.device_name}{item.id === account.session_id ? ' · 当前设备' : ''}</span><button className="button ghost small" type="button" onClick={() => void revoke(item.id)}>撤销</button></div>)}</div>
    </>}
    {message && <p className="muted" role="status">{message}</p>}
  </section>;
}
