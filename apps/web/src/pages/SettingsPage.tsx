import * as Switch from '@radix-ui/react-switch';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, HardDrive, Server, Trash2, Upload } from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';

import { db, defaultPreferences } from '../db/database';
import { clearAllData, exportData, importData, updatePreferences } from '../db/operations';
import type { ExpressionStyle, SupervisionLevel } from '../domain/types';
import { NoSyncProvider } from '../ports';
import { getApiHealth } from '../services/alice-api';
import { useUiStore } from '../state/ui';

const expressionStyles: Array<{ value: ExpressionStyle; label: string; description: string }> = [
  { value: 'minimal', label: '极简', description: '只报告必要结果' },
  { value: 'rational', label: '理性', description: '数据清楚，情绪克制' },
  { value: 'warm', label: '温和', description: '具体肯定，适度陪伴' },
  { value: 'enthusiastic', label: '热情', description: '明显鼓励和庆祝' },
];

export function SettingsPage() {
  useUiStore((state) => state.refreshNonce);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const [apiStatus, setApiStatus] = useState('检查中');
  const [message, setMessage] = useState('');

  useEffect(() => {
    void getApiHealth()
      .then((health) => setApiStatus(`${health.provider} · ${health.model}`))
      .catch(() => setApiStatus('离线 · 手动功能可用'));
  }, []);

  async function downloadBackup() {
    const backup = await exportData();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `alice-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage('备份已经导出。');
  }

  async function uploadBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await importData(JSON.parse(await file.text()) as unknown);
      setMessage('备份已经导入。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '导入失败。');
    } finally {
      event.target.value = '';
    }
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <span className="eyebrow">你的 Alice</span>
          <h1>让方式适合你，而不是反过来。</h1>
          <p>表达风格和监督强度互相独立，可以随时调整。</p>
        </div>
      </header>

      <section className="settings-section">
        <div className="section-heading"><div><span className="eyebrow">人格</span><h2>表达风格</h2></div></div>
        <div className="style-grid">
          {expressionStyles.map((style) => (
            <button
              key={style.value}
              className={preferences.expressionStyle === style.value ? 'style-choice selected' : 'style-choice'}
              onClick={() => void updatePreferences({ expressionStyle: style.value })}
              type="button"
            >
              <strong>{style.label}</strong>
              <span>{style.description}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section two-column-settings">
        <div>
          <span className="eyebrow">监督</span>
          <h2>介入强度</h2>
          <p className="muted">决定 Alice 什么时候提醒、追问多少次。</p>
        </div>
        <select
          value={preferences.supervisionLevel}
          onChange={(event) => void updatePreferences({ supervisionLevel: event.target.value as SupervisionLevel })}
          aria-label="监督强度"
        >
          <option value="gentle">温和</option>
          <option value="standard">标准</option>
          <option value="strict">严格</option>
        </select>
      </section>

      <section className="settings-section">
        <div className="section-heading"><div><span className="eyebrow">庆祝</span><h2>反馈方式</h2></div></div>
        <SettingSwitch label="使用 Emoji" checked={preferences.emojiEnabled} onChange={(emojiEnabled) => void updatePreferences({ emojiEnabled })} />
        <SettingSwitch label="里程碑动画" checked={preferences.celebrationAnimationEnabled} onChange={(celebrationAnimationEnabled) => void updatePreferences({ celebrationAnimationEnabled })} />
        <SettingSwitch label="庆祝音效" checked={preferences.celebrationSoundEnabled} onChange={(celebrationSoundEnabled) => void updatePreferences({ celebrationSoundEnabled })} />
      </section>

      <section className="settings-section connection-grid">
        <div className="connection-card">
          <HardDrive size={20} />
          <div><span>数据</span><strong>IndexedDB · 当前设备</strong></div>
        </div>
        <div className="connection-card">
          <Server size={20} />
          <div><span>模型服务</span><strong>{apiStatus}</strong></div>
        </div>
        <div className="connection-card">
          <div className="status-dot" />
          <div><span>同步</span><strong>{new NoSyncProvider().name} · v0.1</strong></div>
        </div>
      </section>

      <section className="settings-section data-actions">
        <button className="button secondary" type="button" onClick={() => void downloadBackup()}><Download size={17} /> 导出数据</button>
        <label className="button secondary"><Upload size={17} /> 导入数据<input type="file" accept="application/json" onChange={(event) => void uploadBackup(event)} /></label>
        <button
          className="button danger"
          type="button"
          onClick={() => {
            if (window.confirm('确定清除当前设备上的全部 Alice 数据吗？此操作无法撤销。')) {
              void clearAllData().then(() => setMessage('本地数据已清除。'));
            }
          }}
        ><Trash2 size={17} /> 清除本地数据</button>
      </section>
      {message && <p className="settings-message" role="status">{message}</p>}
    </div>
  );
}

function SettingSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="setting-row">
      <span>{label}</span>
      <Switch.Root className="switch-root" checked={checked} onCheckedChange={onChange} aria-label={label}>
        <Switch.Thumb className="switch-thumb" />
      </Switch.Root>
    </div>
  );
}

