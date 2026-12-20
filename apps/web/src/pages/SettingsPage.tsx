import * as Switch from '@radix-ui/react-switch';
import { useLiveQuery } from 'dexie-react-hooks';
import { Bell, Download, HardDrive, Server, Trash2, Upload } from 'lucide-react';
import { type ChangeEvent, useEffect, useState } from 'react';

import { db, defaultPreferences } from '../db/database';
import { LanSyncSection } from '../components/LanSyncSection';
import { clearAllData, exportData, importData, updatePreferences } from '../db/operations';
import type { ExpressionStyle, ModelProviderId, PersonaId, SupervisionLevel } from '../domain/types';
import { getApiHealth, getApiSettings, getRelayModels, requestAssistantResponse } from '../services/alice-api';
import { clearRelayKey, getRelayKey, isRelayKeyPersistent, saveRelayKey, setRelayKeyPersistence } from '../services/relay-session';
import { useUiStore } from '../state/ui';
import { isAndroidApp } from '../platform';
import { nativeRemindersAvailable, requestNativeReminderPermission } from '../services/native-reminders';

const expressionStyles: Array<{ value: ExpressionStyle; label: string; description: string }> = [
  { value: 'minimal', label: '极简', description: '只报告必要结果' },
  { value: 'rational', label: '理性', description: '数据清楚，情绪克制' },
  { value: 'warm', label: '温和', description: '具体肯定，适度陪伴' },
  { value: 'enthusiastic', label: '热情', description: '明显鼓励和庆祝' },
];

const personaProfiles: Array<{ value: PersonaId; label: string; description: string; detail: string }> = [
  { value: 'alice', label: 'Alice', description: '可靠、温和、清晰', detail: '专注于把意图变成下一步行动。' },
  { value: 'whale_girl', label: '大肥鱼', description: '嘴硬、贪吃，办事认真', detail: '能陪你互损，也知道什么时候认真。' },
];

export function SettingsPage() {
  const android = isAndroidApp();
  useUiStore((state) => state.refreshNonce);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const syncStatus = useUiStore((state) => state.syncStatus);
  const isAndroidShell = android;
  const [mobileGroup, setMobileGroup] = useState<'sync' | 'personal' | 'reminders' | 'data' | 'advanced'>('sync');
  const [apiStatus, setApiStatus] = useState('检查中');
  const [apiUrl, setApiUrl] = useState(defaultPreferences.apiBaseUrl);
  const [relayUrl, setRelayUrl] = useState('');
  const [relayModel, setRelayModel] = useState('');
  const [relayKeyInput, setRelayKeyInput] = useState('');
  const [relayKeyPresent, setRelayKeyPresent] = useState(() => Boolean(getRelayKey()));
  const [rememberRelayKey, setRememberRelayKey] = useState(() => isRelayKeyPersistent() || !getRelayKey());
  const [relayModels, setRelayModels] = useState<string[]>([]);
  const [isLoadingRelayModels, setIsLoadingRelayModels] = useState(false);
  const [isSavingRelayConfig, setIsSavingRelayConfig] = useState(false);
  const [relayIssue, setRelayIssue] = useState<{ kind: 'api' | 'relay'; message: string } | null>(null);
  const [relayStatus, setRelayStatus] = useState('');
  const [apiCapabilities, setApiCapabilities] = useState<string[]>([]);
  const [apiSettings, setApiSettings] = useState<Awaited<ReturnType<typeof getApiSettings>> | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setApiUrl(preferences.apiBaseUrl);
  }, [preferences.apiBaseUrl]);

  useEffect(() => {
    setRelayUrl(preferences.relayBaseUrl);
  }, [preferences.relayBaseUrl]);

  useEffect(() => {
    if (preferences.modelProvider === 'openai_compatible') setRelayModel(preferences.modelName);
  }, [preferences.modelProvider, preferences.modelName]);

  useEffect(() => {
    if (android && preferences.modelProvider === 'openai_compatible') {
      setApiStatus('安卓直连中转站 · 无需电脑');
      setApiCapabilities([]);
      return;
    }
    let current = true;
    void Promise.all([getApiHealth(preferences.apiBaseUrl), getApiSettings(preferences.apiBaseUrl)])
      .then(([health, settings]) => {
        if (!current) return;
        setApiStatus(`${health.provider} · ${health.model}`);
        setApiCapabilities(settings.capabilities);
        setApiSettings(settings);
      })
      .catch(() => {
        if (!current) return;
        setApiStatus('离线 · 手动功能可用');
        setApiCapabilities([]);
        setApiSettings(null);
      });
    return () => { current = false; };
  }, [preferences.apiBaseUrl, preferences.modelProvider, android]);

  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => setMessage(''), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function saveApiUrl() {
    const normalized = apiUrl.trim().replace(/\/$/, '');
    if (!/^https?:\/\//.test(normalized)) {
      setMessage('API 地址必须以 http:// 或 https:// 开头。');
      return;
    }
    await updatePreferences({ apiBaseUrl: normalized });
    setMessage('API 地址已保存在当前设备，正在检测连接。');
  }

  async function checkRelayApi(): Promise<boolean> {
    if (android) return true;
    const address = preferences.apiBaseUrl.trim();
    try {
      await getApiHealth(address);
      setRelayIssue(null);
      return true;
    } catch {
      setRelayIssue({ kind: 'api', message: `无法连接桌面的 小记忆 API（${address}）。请启动本机服务或检查 API 地址；安卓版本不需要这一步。` });
      return false;
    }
  }

  async function saveRelayConfig() {
    const normalizedUrl = relayUrl.trim().replace(/\/+$/, '');
    const model = relayModel.trim();
    let parsed: URL;
    try {
      parsed = new URL(normalizedUrl);
    } catch {
      setMessage('请输入中转站提供的 HTTPS API 根地址，通常以 /v1 结尾。');
      return;
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
      setMessage('中转站地址必须是有效的 HTTPS API 根地址。');
      return;
    }
    if (!model) {
      setRelayIssue({ kind: 'relay', message: '请填写模型 ID。若检索没有返回列表，可填入服务商提供的模型 ID。' });
      return;
    }
    if (!relayKeyInput.trim() && !getRelayKey()) {
      setMessage('请填写中转站密钥。');
      return;
    }
    setIsSavingRelayConfig(true);
    setRelayStatus('');
    setRelayIssue(null);
    try {
      if (!await checkRelayApi()) return;
      const candidate = { ...preferences, modelProvider: 'openai_compatible' as const, modelName: model, relayBaseUrl: normalizedUrl };
      await requestAssistantResponse({ message: '请确认连接，只回复连接成功，不生成任何任务草案。',
        preferences: candidate, recentMessages: [], scheduleSummary: [], apiBaseUrl: preferences.apiBaseUrl,
        relayApiKey: relayKeyInput.trim() || getRelayKey() });
      if (relayKeyInput.trim()) saveRelayKey(relayKeyInput, rememberRelayKey);
      setRelayKeyPresent(true);
      setRelayKeyInput('');
      await updatePreferences({
        modelProvider: 'openai_compatible',
        modelName: model,
        relayBaseUrl: normalizedUrl,
      });
      setRelayStatus(`连接成功 · ${model} 已响应，配置已保存${android ? ' · 无需电脑' : ''}`);
      setMessage('中转站连接成功，配置已保存。');
    } catch (error) {
      setRelayIssue({ kind: 'relay', message: error instanceof Error ? error.message : '中转站连接验证失败，未保存新配置。' });
    } finally {
      setIsSavingRelayConfig(false);
    }
  }

  function getValidatedRelayUrl(): string | null {
    const normalizedUrl = relayUrl.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(normalizedUrl);
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('invalid URL');
      }
    } catch {
      setMessage('请输入中转站提供的 HTTPS API 根地址。');
      return null;
    }
    return normalizedUrl;
  }

  async function loadRelayModels() {
    const normalizedUrl = getValidatedRelayUrl();
    const key = relayKeyInput.trim() || getRelayKey();
    if (!normalizedUrl) return;
    if (!key) {
      setMessage('请先填写中转站密钥，再检索模型。');
      return;
    }
    if (!await checkRelayApi()) return;
    setIsLoadingRelayModels(true);
    setRelayStatus('');
    setRelayIssue(null);
    try {
      const models = await getRelayModels({
        apiBaseUrl: preferences.apiBaseUrl,
        relayBaseUrl: normalizedUrl,
        apiKey: key,
      });
      setRelayModels(models);
      if (models.length === 0) {
        setRelayIssue({ kind: 'relay', message: '中转站没有返回模型列表。可手动填写模型 ID，再点击验证并保存。' });
      } else {
        setRelayIssue(null);
        setRelayModel((current) => models.includes(current) ? current : models[0]);
        setMessage(`已读取 ${models.length} 个可用模型，请选择后保存。`);
        setRelayStatus(`中转站已连接 · 读取到 ${models.length} 个可用模型。选择后请验证并保存。`);
      }
    } catch (error) {
      setRelayModels([]);
      setRelayIssue({ kind: 'relay', message: error instanceof Error ? error.message : '无法读取中转站模型列表。' });
    } finally {
      setIsLoadingRelayModels(false);
    }
  }

  async function downloadBackup() {
    const backup = await exportData();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `小记忆-备份-${new Date().toISOString().slice(0, 10)}.json`;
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

  async function toggleAndroidReminders(enabled: boolean) {
    if (enabled) {
      try {
        if (!(await requestNativeReminderPermission())) {
          setMessage('请允许小记忆 发送通知，再重新开启系统提醒。');
          return;
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : '无法申请安卓提醒权限。');
        return;
      }
    }
    await updatePreferences({ androidRemindersEnabled: enabled });
    setMessage(enabled ? '安卓系统提醒已开启。' : '安卓系统提醒已关闭。');
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          {!android && <span className="eyebrow">你的小记忆</span>}
          <h1>{android ? '设置' : '让方式适合你，而不是反过来。'}</h1>
          {!android && <p>人格角色、表达风格和监督强度互相独立，可以随时调整。</p>}
        </div>
      </header>

      {android && <nav className="mobile-settings-nav" aria-label="设置分类">
        {([['sync', '同步'], ['personal', '陪伴'], ['reminders', '提醒'], ['data', '数据'], ['advanced', '开发']] as const).map(([id, label]) => <button key={id} type="button" className={mobileGroup === id ? 'active' : ''} aria-current={mobileGroup === id ? 'page' : undefined} onClick={() => setMobileGroup(id)}>{label}</button>)}
      </nav>}

      <div className="settings-mobile-group" data-active={!android || mobileGroup === 'sync'}>
      <LanSyncSection apiUrl={preferences.apiBaseUrl} />
      </div>

      <div className="settings-mobile-group" data-active={!android || mobileGroup === 'personal'}>

      <section className="settings-section">
        <div className="section-heading"><div><span className="eyebrow">人格角色</span><h2>选择陪伴方式</h2></div></div>
        <div className="persona-grid">
          {personaProfiles.map((persona) => (
            <button
              key={persona.value}
              className={preferences.personaId === persona.value ? 'persona-choice selected' : 'persona-choice'}
              aria-pressed={preferences.personaId === persona.value}
              onClick={() => void updatePreferences({ personaId: persona.value })}
              type="button"
            >
              <span className={`persona-avatar persona-${persona.value}`}>{persona.value === 'alice' ? 'A' : <img className="big-fish-choice-art" src="/personas/big-fish/hello.png" alt="" />}</span>
              <span><strong>{persona.label}</strong><small>{persona.description}</small><small>{persona.detail}</small></span>
            </button>
          ))}
        </div>
      </section>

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
      </div>

      <div className="settings-mobile-group" data-active={!android || mobileGroup === 'reminders'}>

      <section className="settings-section supervision-settings">
        <div className="section-heading"><div><span className="eyebrow">提醒</span><h2>监督闭环</h2></div><Bell size={20} /></div>
        <label className="setting-field">
          <span>提前提醒</span>
          <select
            value={preferences.reminderMinutesBefore}
            onChange={(event) => void updatePreferences({ reminderMinutesBefore: Number(event.target.value) })}
            aria-label="提前提醒时间"
          >
            <option value={5}>提前 5 分钟</option>
            <option value={10}>提前 10 分钟</option>
            <option value={20}>提前 20 分钟</option>
            <option value={30}>提前 30 分钟</option>
          </select>
        </label>
        <label className="setting-field">
          <span>错过事项</span>
          <select
            value={preferences.missedTaskAction}
            onChange={(event) => void updatePreferences({ missedTaskAction: event.target.value as 'notify' | 'reschedule' })}
            aria-label="错过事项处理"
          >
            <option value="notify">仅提醒</option>
            <option value="reschedule">提醒我重新安排</option>
          </select>
        </label>
        <SettingSwitch label="每日简报" checked={preferences.dailyBriefEnabled} onChange={(dailyBriefEnabled) => void updatePreferences({ dailyBriefEnabled })} />
        <SettingSwitch label="完成后鼓励" checked={preferences.encouragementEnabled} onChange={(encouragementEnabled) => void updatePreferences({ encouragementEnabled })} />
        {nativeRemindersAvailable() && <>
          <SettingSwitch label="系统提醒" checked={preferences.androidRemindersEnabled !== false} onChange={(androidRemindersEnabled) => void toggleAndroidReminders(androidRemindersEnabled)} />
          <p className="muted">首次开启需允许通知。每项任务也可单独选择准时或提前提醒；系统不允许精确闹钟时仍会使用可用的省电调度。</p>
        </>}
      </section>

      <section className="settings-section">
        <div className="section-heading"><div><span className="eyebrow">庆祝</span><h2>反馈方式</h2></div></div>
        <SettingSwitch label="使用 Emoji" checked={preferences.emojiEnabled} onChange={(emojiEnabled) => void updatePreferences({ emojiEnabled })} />
        <SettingSwitch label="里程碑动画" checked={preferences.celebrationAnimationEnabled} onChange={(celebrationAnimationEnabled) => void updatePreferences({ celebrationAnimationEnabled })} />
        <SettingSwitch label="庆祝音效" checked={preferences.celebrationSoundEnabled} onChange={(celebrationSoundEnabled) => void updatePreferences({ celebrationSoundEnabled })} />
      </section>
      </div>

      <div className="settings-mobile-group" data-active={!android || mobileGroup === 'advanced'}>

      <section className="settings-section developer-toggle">
        <div>
          <span className="eyebrow">开发</span>
          <h2>开发者模式</h2>
          <p className="muted">开启后显示 Debug 页面，可查看提示词、上下文和本次会话日志。日志只保存在内存。</p>
        </div>
        <SettingSwitch label="显示开发者工具" checked={preferences.developerModeEnabled} onChange={(developerModeEnabled) => void updatePreferences({ developerModeEnabled })} />
      </section>

      <section className="settings-section connection-grid">
        <div className="connection-card">
          <HardDrive size={20} />
          <div><span>数据</span><strong>IndexedDB · 当前设备</strong></div>
        </div>
        <div className="connection-card">
          <Server size={20} />
          <div><span>当前模型</span><strong>{preferences.modelProvider} · {preferences.modelName}</strong></div>
        </div>
        <div className="connection-card">
          <div className="status-dot" />
          <div><span>同步</span><strong>{syncStatus}</strong></div>
        </div>
      </section>

      {preferences.developerModeEnabled ? <section className="settings-section api-settings">
        <div>
          <span className="eyebrow">API 接口</span>
          <h2>模型服务地址</h2>
          <p className="muted">{isAndroidShell ? '中转站由手机直接连接，不需要电脑。局域网地址只用于设备同步或电脑上的本地模型。' : '小记忆 API 地址用于连接后端。局域网互通时使用电脑的私有 IP。中转站地址和密钥请填在下方独立区域。'}</p>
        </div>
        <div className="api-model-grid">
          <label className="setting-field">
            <span>模型提供者</span>
            <select
              aria-label="模型提供者"
              disabled={isLoadingRelayModels || isSavingRelayConfig}
              value={preferences.modelProvider}
              onChange={(event) => {
                const provider = event.target.value as ModelProviderId;
                setRelayStatus('');
                setRelayIssue(null);
                const models = apiSettings?.available_models[provider] ?? [];
                if (provider === 'openai_compatible') {
                  void updatePreferences({ modelProvider: provider, modelName: relayModel || '' });
                } else {
                  void updatePreferences({ modelProvider: provider, modelName: models[0] ?? preferences.modelName });
                }
              }}
            >
              <option value="mock">Mock（本地规则）</option>
              <option value="ollama">Ollama（本地模型）</option>
              <option value="openai_compatible">OpenAI 兼容中转站</option>
            </select>
          </label>
          {preferences.modelProvider !== 'openai_compatible' && <label className="setting-field">
            <span>模型</span>
            <select
              aria-label="模型名称"
              value={preferences.modelName}
              onChange={(event) => void updatePreferences({ modelName: event.target.value })}
            >
              {(apiSettings?.available_models[preferences.modelProvider] ?? [preferences.modelName]).map((model) => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>}
        </div>
        {preferences.modelProvider === 'openai_compatible' ? (
          <fieldset className="relay-fields" aria-label="中转站连接" disabled={isSavingRelayConfig || isLoadingRelayModels}>
            <p className="muted">{android ? '手机通过 HTTPS 直连中转站，与局域网数据同步互不依赖。' : <>填写地址和密钥后，小记忆会经由本机 API 调用兼容的 <code>GET /models</code>，只显示该密钥有权限使用的模型。DeepSeek 官方地址可填 <code>https://api.deepseek.com</code>；多数中转站通常以 <code>/v1</code> 结尾。</>}</p>
            <label>
              <span>中转站 API 根地址</span>
              <input aria-label="中转站 API 根地址" value={relayUrl} onChange={(event) => { setRelayUrl(event.target.value); setRelayModels([]); setRelayIssue(null); setRelayStatus(''); }} placeholder="https://example.com/v1" autoComplete="url" />
            </label>
            <label>
              <span>API 密钥</span>
              <input aria-label="中转站 API 密钥" type="password" value={relayKeyInput} onChange={(event) => { setRelayKeyInput(event.target.value); setRelayIssue(null); setRelayStatus(''); }} placeholder={relayKeyPresent ? '密钥已保存；留空则继续使用' : '填写中转站提供的密钥'} autoComplete="off" />
            </label>
            <label className="relay-remember"><input type="checkbox" checked={rememberRelayKey} onChange={(event) => { setRememberRelayKey(event.target.checked); if (getRelayKey()) setRelayKeyPersistence(event.target.checked); }} /><span>在此设备记住密钥</span></label>
            <div className="relay-actions">
              <button className="button secondary" type="button" onClick={() => void loadRelayModels()} disabled={isLoadingRelayModels}>{isLoadingRelayModels ? '正在检索模型…' : '检索可用模型'}</button>
            </div>
            {relayIssue && <div className="relay-connection-issue" role="alert">
              <span>{relayIssue.message}</span>
              {android && relayIssue.kind === 'api' && <button className="button secondary small" type="button" onClick={() => { setMobileGroup('sync'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>设置 小记忆地址</button>}
            </div>}
            {relayStatus && <p className="relay-connection-status" role="status">{relayStatus}</p>}
            {relayModels.length > 0 ? (
              <label>
                <span>可用模型</span>
                <select aria-label="中转站模型名称" value={relayModel} onChange={(event) => { setRelayModel(event.target.value); setRelayStatus(''); }}>
                  {relayModels.map((model) => <option key={model} value={model}>{model}</option>)}
                </select>
              </label>
            ) : (
              <label>
                <span>模型名称</span>
                <input aria-label="中转站模型名称" value={relayModel} onChange={(event) => { setRelayModel(event.target.value); setRelayStatus(''); }} placeholder="检索后自动选择；不支持列表时可手动填写" autoComplete="off" />
              </label>
            )}
            <div className="relay-actions">
              <button className="button primary" type="button" disabled={isSavingRelayConfig || isLoadingRelayModels} onClick={() => void saveRelayConfig()}>{isSavingRelayConfig ? '正在验证模型…' : '验证并保存中转站'}</button>
              {relayKeyPresent && <button className="button ghost" type="button" onClick={() => { clearRelayKey(); setRelayKeyPresent(false); setRelayKeyInput(''); setRelayStatus(''); setMessage('当前设备的中转站密钥已清除。'); }}>清除中转站密钥</button>}
            </div>
            <p className="muted">选中时，密钥仅保存在此设备的浏览器存储中，关闭后仍可使用；共享设备建议取消勾选。浏览器脚本可以访问本地存储，因此不要在不信任的设备上保存密钥。密钥不写入 IndexedDB、备份或 Debug 日志。发送消息时，必要的对话和日程摘要会交给所选中转站处理。</p>
          </fieldset>
        ) : <p className="muted">模型选择只保存在当前设备。Ollama 需要在 API 所在环境中提前安装并运行对应模型。</p>}
        {!(android && preferences.modelProvider === 'openai_compatible') && <><div className="api-url-row">
          <input aria-label="小记忆 API 地址" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} placeholder="http://127.0.0.1:8000" />
          <button className="button secondary" type="button" onClick={() => void saveApiUrl()}>保存并检测</button>
        </div>
        <button className="button ghost small" type="button" onClick={() => { setApiUrl(defaultPreferences.apiBaseUrl); void updatePreferences({ apiBaseUrl: defaultPreferences.apiBaseUrl }); setMessage('小记忆 API 地址已恢复为本地默认值。'); }}>恢复本地 小记忆 API 地址</button>
        <p className="muted">连接状态：{apiStatus}</p>
        {apiCapabilities.length > 0 && <p className="muted">已启用能力：{apiCapabilities.join(' · ')}</p>}
        </>}
      </section> : (
        <section className="settings-section api-locked">
          <div>
            <span className="eyebrow">API 接口</span>
            <h2>模型服务配置已收起</h2>
            <p className="muted">开启开发者模式后，可以设置 小记忆 API 地址、中转站、API 密钥和模型。局域网互通时填写电脑的私有 IP；<code>127.0.0.1</code> 只代表当前设备。</p>
          </div>
          <button className="button secondary" type="button" onClick={() => void updatePreferences({ developerModeEnabled: true })}>开启开发者模式</button>
        </section>
      )}
      </div>

      <div className="settings-mobile-group" data-active={!android || mobileGroup === 'data'}>

      <section className="settings-section data-actions">
        <button className="button secondary" type="button" onClick={() => void downloadBackup()}><Download size={17} /> 导出数据</button>
        <label className="button secondary"><Upload size={17} /> 导入数据<input type="file" accept="application/json" onChange={(event) => void uploadBackup(event)} /></label>
        <button
          className="button danger"
          type="button"
          onClick={() => {
            if (window.confirm('确定清除当前设备上的全部 小记忆数据吗？此操作无法撤销。')) {
              void clearAllData().then(() => { clearRelayKey(); setRelayKeyPresent(false); setRelayKeyInput(''); setMessage('本地数据已清除。'); });
            }
          }}
        ><Trash2 size={17} /> 清除本地数据</button>
      </section>
      </div>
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
