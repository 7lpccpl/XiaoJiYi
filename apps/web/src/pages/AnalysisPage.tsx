import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUp, RefreshCw } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { buildAnalysisContext } from '../analytics/analysis-context';
import { calculateMetrics, deriveLocalObservation } from '../analytics/metrics';
import { db, defaultPreferences } from '../db/database';
import { addAnalysisMessage, updatePreferences } from '../db/operations';
import { requestAnalysisResponse } from '../services/alice-api';
import { useUiStore } from '../state/ui';
import { isAndroidApp } from '../platform';

const statusLabel = {
  completed: '已完成', missed: '已错过',
};

export function AnalysisPage() {
  const android = isAndroidApp();
  useUiStore((state) => state.refreshNonce);
  const queriedTasks = useLiveQuery(() => db.tasks.toArray(), []);
  const queriedBlocks = useLiveQuery(() => db.calendarBlocks.toArray(), []);
  const queriedRecords = useLiveQuery(() => db.executionRecords.toArray(), []);
  const queriedMessages = useLiveQuery(() => db.messages.orderBy('createdAt').toArray(), []);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const assistantName = preferences.personaId === 'whale_girl' ? '大肥鱼' : 'Alice';
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tasks = useMemo(() => queriedTasks ?? [], [queriedTasks]);
  const blocks = useMemo(() => queriedBlocks ?? [], [queriedBlocks]);
  const records = useMemo(() => queriedRecords ?? [], [queriedRecords]);
  const messages = useMemo(() => (queriedMessages ?? []).filter((message) => message.channel === 'analysis'), [queriedMessages]);
  const metrics = useMemo(() => {
    const now = Date.now();
    const recentBlocks = blocks.filter((block) => {
      const relevantAt = block.status === 'completed' ? block.updatedAt : block.startAt;
      const started = new Date(relevantAt).getTime();
      return (block.status === 'completed' || block.status === 'missed')
        && started >= now - 14 * 86_400_000 && started <= now;
    });
    const blockIds = new Set(recentBlocks.map((block) => block.id));
    return calculateMetrics(tasks, recentBlocks, records.filter((record) => blockIds.has(record.blockId)));
  }, [tasks, blocks, records]);
  const local = useMemo(() => deriveLocalObservation(metrics), [metrics]);
  const context = useMemo(() => buildAnalysisContext(tasks, blocks, records), [tasks, blocks, records]);
  const latestSummary = [...messages].reverse().find((message) => message.analysisSummary);
  const summary = latestSummary?.analysisSummary;
  const summaryStale = Boolean(latestSummary && (
    tasks.some((task) => task.updatedAt > latestSummary.createdAt)
    || blocks.some((block) => block.updatedAt > latestSummary.createdAt)
    || records.some((record) => record.occurredAt > latestSummary.createdAt)
  ));
  const chatMessages = messages.filter((message) => !message.analysisSummary);

  async function generateAnalysis() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await requestAnalysisResponse({
        mode: 'summary', message: '请根据最近的真实执行记录，给我一段温和、具体的复盘。',
        preferences, tasks: context, recentMessages: chatMessages,
      });
      await addAnalysisMessage('assistant', result.reply, result.provider, {
        headline: result.headline, evidence: result.evidence ?? [], suggestion: result.suggestion,
      });
      await updatePreferences({ analysisLastGeneratedAt: new Date().toISOString() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '分析暂时不可用，本地记录仍在。');
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage(rawContent: string) {
    const content = rawContent.trim();
    if (!content || busy) return;
    setBusy(true);
    setError('');
    setDraft('');
    try {
      await addAnalysisMessage('user', content);
      const result = await requestAnalysisResponse({
        mode: 'chat', message: content, preferences, tasks: context,
        recentMessages: chatMessages,
      });
      await addAnalysisMessage('assistant', result.reply, result.provider);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法回答，你的提问已保存在此设备。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack analysis-page">
      <section className="analysis-lead" aria-label={`${assistantName} 的分析结论`}>
        <div className="analysis-lead-top">
          <span className="eyebrow">{android ? '分析' : `${assistantName} 的观察 · 支持你的节奏`}</span>
          <button className="button secondary" type="button" onClick={() => void generateAnalysis()} disabled={busy || queriedTasks === undefined}>
            <RefreshCw size={16} /> {busy ? '分析中…' : summary ? '重新分析' : `请 ${assistantName} 分析`}
          </button>
        </div>
        <h1>{summary?.headline ?? local.title}</h1>
        <p className="analysis-lead-advice">{summary?.suggestion ?? local.detail}</p>
        <span className="analysis-source">
          {android ? (summary && latestSummary ? `${latestSummary.provider === 'mock' ? '本地模拟' : 'AI 分析'}${summaryStale ? ' · 记录已更新' : ''}` : '本地观察') : summary && latestSummary
            ? `${latestSummary.provider === 'mock' ? '本地模拟分析' : 'AI 分析'} · ${new Date(latestSummary.createdAt).toLocaleString('zh-CN', { hour12: false })}${summaryStale ? ' · 记录有更新，可重新分析' : ''}`
            : `本地观察 · 点击按钮后，${assistantName} 才会读取下方记录并生成 AI 分析`}
        </span>
        {android ? <details className="analysis-evidence mobile-analysis-evidence"><summary>查看依据</summary>
          {(summary?.evidence ?? [local.evidence]).map((item, index) => <p key={`${index}-${item}`}>{item}</p>)}
        </details> : <div className="analysis-evidence">
          <strong>为什么这样说</strong>
          {(summary?.evidence ?? [local.evidence]).map((item, index) => <p key={`${index}-${item}`}>{item}</p>)}
        </div>}
      </section>

      <section className="analysis-dialog" aria-label={`与 ${assistantName} 讨论复盘`}>
        <div className="analysis-dialog-heading">
          <div>
            {!android && <span className="eyebrow">一起复盘</span>}
            <h2>{android ? `问问 ${assistantName}` : `有疑问，直接问 ${assistantName}`}</h2>
          </div>
          {!android && <p>只看已完成和已明确错过的任务；你决定接下来怎么做。</p>}
        </div>
        <div className="analysis-chat-history" role="log" aria-live="polite">
          {chatMessages.length === 0 && (
            android ? <div className="analysis-question-chips">
              {['这周做得怎么样？', '哪件事最容易拖延？'].map((question) => <button key={question} type="button" disabled={busy} onClick={() => void sendMessage(question)}>{question}</button>)}
            </div> : <p className="analysis-chat-empty">例如：“哪项任务最容易拖到很晚？”或“这周有什么做得不错？”</p>
          )}
          {chatMessages.map((message) => (
            <div className={`analysis-chat-line ${message.role}`} key={message.id}>
              <span>{message.role === 'assistant' ? assistantName : '我'}</span>
              <p>{message.content}</p>
            </div>
          ))}
          {busy && <p className="analysis-chat-pending">{assistantName} 正在整理记录…</p>}
        </div>
        <form className="analysis-chat-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void sendMessage(draft); }}>
          <label className="sr-only" htmlFor="analysis-question">向 {assistantName} 提问</label>
          <input id="analysis-question" value={draft} onChange={(event) => setDraft(event.target.value)}
            placeholder="聊聊我的执行情况…" maxLength={2000} disabled={busy} />
          <button type="submit" className="button primary" disabled={busy || !draft.trim()} aria-label="发送分析问题"><ArrowUp size={18} /></button>
        </form>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </section>

      <details className="analysis-records">
        <summary>{android ? `查看记录（${context.length}）` : `查看分析依据 · 最近 14 天完成与错过的记录（${context.length} 项）`}</summary>
        <p>已完成 {context.filter((item) => item.status === 'completed').length} 项 · 已错过 {context.filter((item) => item.status === 'missed').length} 项 · 推迟 {context.reduce((sum, item) => sum + item.postponed_count, 0)} 次。未开始和进行中的任务不参与，也不对你打分。</p>
        <div className="analysis-record-list">
          {context.length === 0 && <p>暂时没有记录。开始、完成或调整任务后，再来看看。</p>}
          {context.map((item, index) => (
            <div key={`${item.title}-${item.scheduled_at ?? index}`}>
              <strong>{item.title}</strong><span>{statusLabel[item.status]}</span>
              <small>{item.scheduled_at && `计划 ${new Date(item.scheduled_at).toLocaleString('zh-CN', { hour12: false })} · `}
                {item.started_at && `实际 ${new Date(item.started_at).toLocaleString('zh-CN', { hour12: false })} 开始 · `}
                {item.start_offset_minutes !== undefined && `开始${item.start_offset_minutes > 0 ? `晚 ${item.start_offset_minutes}` : item.start_offset_minutes < 0 ? `早 ${Math.abs(item.start_offset_minutes)}` : '准时'}${item.start_offset_minutes === 0 ? '' : ' 分钟'} · `}
                {item.completed_at && `${new Date(item.completed_at).toLocaleString('zh-CN', { hour12: false })} 完成 · `}
                {item.completion_offset_minutes !== undefined && `完成${item.completion_offset_minutes > 0 ? `晚 ${item.completion_offset_minutes}` : item.completion_offset_minutes < 0 ? `早 ${Math.abs(item.completion_offset_minutes)}` : '按时'}${item.completion_offset_minutes === 0 ? '' : ' 分钟'} · `}
                {item.estimated_minutes && `预计 ${item.estimated_minutes} 分钟`}
                {item.actual_minutes !== undefined && ` · 实际 ${item.actual_minutes} 分钟`}
                {item.postponed_count > 0 && ` · 推迟 ${item.postponed_count} 次`}</small>
            </div>
          ))}
        </div>
      </details>
      {android ? <details className="analysis-privacy mobile-analysis-privacy"><summary>数据使用说明</summary><p>点击分析或发送问题时，只有已完成和已明确错过的任务摘要会发给所选模型；分析不会自动改动日程。</p></details> : <p className="analysis-privacy">记录保存在当前设备及已启用的账号同步中；点击分析或发送问题时，只有已完成和已明确错过的任务摘要会发给你选用的模型。未开始、进行中和未来任务不参与分析；分析不会自动改动日程。</p>}
    </div>
  );
}
