import { useLiveQuery } from 'dexie-react-hooks';
import { Bug, Clipboard, Database, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { db, defaultPreferences } from '../db/database';
import { updatePreferences } from '../db/operations';
import type { PromptOverrides } from '../domain/types';
import { getDeveloperInfo } from '../services/alice-api';
import { type DebugEvent, useUiStore } from '../state/ui';

export function DebugPage() {
  const navigate = useNavigate();
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const debugEvents = useUiStore((state) => state.debugEvents);
  const clearDebugEvents = useUiStore((state) => state.clearDebugEvents);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof getDeveloperInfo>> | null>(null);
  const [error, setError] = useState('');
  const [promptDraft, setPromptDraft] = useState<PromptOverrides>({});
  const [promptStatus, setPromptStatus] = useState('');
  const localSummary = useLiveQuery(async () => ({
    tasks: await db.tasks.count(),
    blocks: await db.calendarBlocks.count(),
    records: await db.executionRecords.count(),
    messages: await db.messages.count(),
  }), []);

  const loadInfo = useCallback(async () => {
    setError('');
    try {
      setInfo(await getDeveloperInfo(preferences.apiBaseUrl));
    } catch {
      setError('无法读取 API 提示词信息，请确认 API 服务正在运行。');
    }
  }, [preferences.apiBaseUrl]);

  useEffect(() => {
    if (preferences.developerModeEnabled) void loadInfo();
  }, [loadInfo, preferences.developerModeEnabled]);

  useEffect(() => { setPromptDraft(preferences.promptOverrides ?? {}); }, [preferences.promptOverrides]);

  async function savePrompts() {
    const values = [promptDraft.base_system_prompt, promptDraft.note_title_prompt,
      ...Object.values(promptDraft.persona_prompts ?? {}),
      ...Object.values(promptDraft.expression_style_prompts ?? {}),
      ...Object.values(promptDraft.supervision_prompts ?? {}),
      ...(promptDraft.output_rules ?? [])];
    if (values.some((value) => value !== undefined && (!value.trim() || value.length > 8000))) {
      setPromptStatus('每段提示词须为非空文本，且不超过 8000 字。');
      return;
    }
    await updatePreferences({ promptOverrides: promptDraft });
    setPromptStatus('提示词已保存在当前设备。');
  }

  async function resetPrompts() {
    await updatePreferences({ promptOverrides: {} });
    setPromptDraft({});
    setPromptStatus('已恢复默认提示词。');
  }

  if (!preferences.developerModeEnabled) {
    return (
      <section className="debug-locked">
        <Bug size={28} />
        <h1>开发者模式未开启</h1>
        <p>开启后可以查看提示词、模型输出和本地调试日志。</p>
        <button className="button primary" onClick={() => navigate('/settings')} type="button">前往设置</button>
      </section>
    );
  }

  return (
    <div className="page-stack debug-page">
      <header className="page-header">
        <div>
          <span className="eyebrow">Developer mode</span>
          <h1>看见 Alice 如何思考。</h1>
          <p>这里展示提示词规则、最小上下文和本次会话的调试事件。日志只保存在当前页面内存。</p>
        </div>
        <button className="button secondary" onClick={() => void loadInfo()} type="button"><RefreshCw size={16} /> 刷新提示词</button>
      </header>

      {error && <p className="inline-error">{error}</p>}

      <section className="debug-summary">
        <div><Database size={18} /><span>本地数据</span><strong>{localSummary ? `${localSummary.tasks} 个任务 · ${localSummary.blocks} 个时间块` : '读取中'}</strong></div>
        <div><span>模型提供者</span><strong>{info ? `${info.provider} · ${info.model}` : '读取中'}</strong></div>
        <div><span>当前人格</span><strong>{preferences.personaId === 'alice' ? 'Alice' : '鲸鱼娘'}</strong></div>
        <div><span>调试事件</span><strong>{debugEvents.length} 条（内存）</strong></div>
      </section>

      {info && (
        <>
          <section className="debug-section">
            <div className="section-heading"><div><span className="eyebrow">Prompt editor</span><h2>调整提示词</h2></div></div>
            <p className="muted">只保存在当前设备。Ollama 和中转站模型会读取修改；Mock 仍按确定性规则运行。结构校验与确认流程由程序执行。</p>
            <div className="prompt-editor-grid">
              <label>系统提示词<textarea aria-label="编辑系统提示词" value={promptDraft.base_system_prompt ?? info.base_system_prompt} onChange={(event) => setPromptDraft((current) => ({ ...current, base_system_prompt: event.target.value }))} /></label>
              {Object.entries(info.persona_prompts).map(([key, value]) => <label key={key}>人格 · {key}<textarea aria-label={`编辑人格 ${key}`} value={promptDraft.persona_prompts?.[key] ?? value} onChange={(event) => setPromptDraft((current) => ({ ...current, persona_prompts: { ...current.persona_prompts, [key]: event.target.value } }))} /></label>)}
              {Object.entries(info.expression_style_prompts).map(([key, value]) => <label key={key}>表达 · {key}<textarea aria-label={`编辑表达 ${key}`} value={promptDraft.expression_style_prompts?.[key] ?? value} onChange={(event) => setPromptDraft((current) => ({ ...current, expression_style_prompts: { ...current.expression_style_prompts, [key]: event.target.value } }))} /></label>)}
              {Object.entries(info.supervision_prompts).map(([key, value]) => <label key={key}>监督 · {key}<textarea aria-label={`编辑监督 ${key}`} value={promptDraft.supervision_prompts?.[key] ?? value} onChange={(event) => setPromptDraft((current) => ({ ...current, supervision_prompts: { ...current.supervision_prompts, [key]: event.target.value } }))} /></label>)}
              <label>输出规则（每行一条）<textarea aria-label="编辑输出规则" value={(promptDraft.output_rules ?? info.output_rules).join('\n')} onChange={(event) => setPromptDraft((current) => ({ ...current, output_rules: event.target.value.split('\n') }))} /></label>
              <label>便签命名<textarea aria-label="编辑便签命名提示词" value={promptDraft.note_title_prompt ?? info.note_title_prompt} onChange={(event) => setPromptDraft((current) => ({ ...current, note_title_prompt: event.target.value }))} /></label>
            </div>
            <div className="proposal-actions"><button className="button primary small" type="button" onClick={() => void savePrompts()}>保存提示词</button><button className="button ghost small" type="button" onClick={() => void resetPrompts()}>恢复默认</button></div>
            {promptStatus && <p role="status">{promptStatus}</p>}
          </section>
          <section className="debug-section">
            <div className="section-heading"><div><span className="eyebrow">Prompt policy</span><h2>基础系统提示词</h2></div></div>
            <pre className="prompt-block">{info.base_system_prompt}</pre>
          </section>
          <section className="debug-section">
            <div className="section-heading"><div><span className="eyebrow">Personas</span><h2>人格角色提示词</h2></div></div>
            <div className="prompt-grid">
              {Object.entries(info.persona_prompts).map(([persona, prompt]) => <PromptItem key={`persona-${persona}`} label={`人格 · ${persona}`} prompt={prompt} />)}
            </div>
          </section>
          <section className="debug-section">
            <div className="section-heading"><div><span className="eyebrow">Modes</span><h2>表达与监督模式</h2></div></div>
            <div className="prompt-grid">
              {Object.entries(info.expression_style_prompts).map(([mode, prompt]) => <PromptItem key={`expression-${mode}`} label={`表达 · ${mode}`} prompt={prompt} />)}
              {Object.entries(info.supervision_prompts).map(([mode, prompt]) => <PromptItem key={`supervision-${mode}`} label={`监督 · ${mode}`} prompt={prompt} />)}
            </div>
          </section>
          <section className="debug-section">
            <div className="section-heading"><div><span className="eyebrow">Contract</span><h2>输出规则与上下文</h2></div></div>
            <div className="debug-columns">
              <div><h3>输出规则</h3><ul>{info.output_rules.map((rule) => <li key={rule}>{rule}</li>)}</ul></div>
              <div><h3>允许发送的最小上下文</h3><ul>{info.request_context_fields.map((field) => <li key={field}>{field}</li>)}</ul></div>
            </div>
          </section>
        </>
      )}

      <section className="debug-section">
        <div className="section-heading">
          <div><span className="eyebrow">Runtime log</span><h2>调试窗口</h2></div>
          <button className="button ghost small" onClick={clearDebugEvents} type="button"><Trash2 size={15} /> 清空日志</button>
        </div>
        {debugEvents.length ? <div className="debug-events">{[...debugEvents].reverse().map((event) => <DebugEventItem event={event} key={event.id} />)}</div> : <p className="muted">还没有事件。去 Alice 页面发送一条消息后回来查看。</p>}
      </section>
    </div>
  );
}

function PromptItem({ label, prompt }: { label: string; prompt: string }) {
  async function copy() {
    await navigator.clipboard?.writeText(prompt);
  }
  return <article className="prompt-item"><div><strong>{label}</strong><button aria-label={`复制${label}`} className="icon-button" onClick={() => void copy()} type="button"><Clipboard size={14} /></button></div><p>{prompt}</p></article>;
}

function DebugEventItem({ event }: { event: DebugEvent }) {
  return <details className="debug-event"><summary><span>{event.type}</span><strong>{event.label}</strong><time>{new Date(event.timestamp).toLocaleTimeString('zh-CN')}</time></summary><pre>{JSON.stringify({ durationMs: event.durationMs, payload: event.payload }, null, 2)}</pre></details>;
}
