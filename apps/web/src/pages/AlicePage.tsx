import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUp, BookOpen, CalendarDays, MessageCircle, Plus, Sparkles } from 'lucide-react';
import { addDays, format } from 'date-fns';
import { type FormEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ProposalCard } from '../components/ProposalCard';
import { BigFishAvatar } from '../components/BigFish';
import { CharacterText } from '../components/CharacterText';
import { bigFishImages } from '../theme';
import { db, defaultPreferences } from '../db/database';
import {
  addMessage,
  saveDiary,
  confirmProposal,
  createManualScheduleProposal,
  rejectProposal,
  storeProposals,
  updateBreakdownProposal,
  updateRecurrenceProposal,
} from '../db/operations';
import type { BreakdownProposalPayload, RecurrenceProposalPayload } from '../domain/types';
import { requestAssistantResponse, requestConversationResponse } from '../services/alice-api';
import { buildDayContext } from '../domain/day-context';
import { dateInTimezone } from '../domain/recurrence';
import { useUiStore } from '../state/ui';
import { isAndroidApp } from '../platform';

const suggestions = [
  '明天下午三点安排一个小时学习 AIGC',
  '帮我把今天剩下的事情理清楚',
  '我现在很难开始，先帮我拆小一点',
];
const MEMORY_TRIGGER_MESSAGES = 24;
const MEMORY_TRIGGER_CHARS = 24000;
const MEMORY_KEEP_MESSAGES = 12;

function nextManualStart(): Date {
  const start = new Date();
  start.setSeconds(0, 0);
  start.setMinutes(Math.ceil((start.getMinutes() + 5) / 15) * 15);
  return start;
}

export function AlicePage() {
  const android = isAndroidApp();
  const location = useLocation();
  const navigate = useNavigate();
  const requestedMode = (location.state as { mode?: string } | null)?.mode;
  const [mode, setMode] = useState<'chat' | 'plan' | 'manual'>(requestedMode === 'manual' ? 'manual' : 'chat');
  const sendLock = useRef(false);
  const [manualComposerOpen, setManualComposerOpen] = useState(true);
  const [manualTitle, setManualTitle] = useState('');
  const [manualInitialStart] = useState(nextManualStart);
  const [manualDate, setManualDate] = useState(() => format(manualInitialStart, 'yyyy-MM-dd'));
  const [manualTime, setManualTime] = useState(() => format(manualInitialStart, 'HH:mm'));
  const [manualCustomTime, setManualCustomTime] = useState(true);
  const [manualMinutes, setManualMinutes] = useState(25);
  const [manualCustomDuration, setManualCustomDuration] = useState(false);
  const [manualDaily, setManualDaily] = useState(false);
  const [manualStatus, setManualStatus] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const draft = useUiStore((state) => state.assistantDraft);
  const setDraft = useUiStore((state) => state.setDraft);
  useUiStore((state) => state.refreshNonce);
  const [sending, setSending] = useState(false);
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({});
  const conversationRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const handledAutoPrompt = useRef<string | undefined>(undefined);
  const activePlanningId = useRef<string | undefined>(undefined);
  const queriedMessages = useLiveQuery(() => db.messages.orderBy('createdAt').toArray(), []);
  const queriedProposals = useLiveQuery(
    () => db.proposals.where('status').equals('pending').sortBy('createdAt'),
    [],
  );
  const queriedTasks = useLiveQuery(() => db.tasks.toArray(), []);
  const queriedRecords = useLiveQuery(() => db.executionRecords.orderBy('occurredAt').toArray(), []);
  const messages = useMemo(() => (queriedMessages ?? []).filter((message) => message.channel !== 'analysis'), [queriedMessages]);
  const proposals = useMemo(() => queriedProposals ?? [], [queriedProposals]);
  const chatProposals = proposals.filter((proposal) => proposal.messageId !== 'manual-input');
  const manualProposals = proposals.filter((proposal) => proposal.messageId === 'manual-input');
  const tasks = useMemo(() => queriedTasks ?? [], [queriedTasks]);
  const records = useMemo(() => queriedRecords ?? [], [queriedRecords]);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const queriedScheduleSummary = useLiveQuery(
    () => db.calendarBlocks.orderBy('startAt').toArray(),
    [],
  );
  const allBlocks = useMemo(() => queriedScheduleSummary ?? [], [queriedScheduleSummary]);
  const scheduleSummary = useMemo(() => allBlocks.filter((block) => block.status === 'planned' || block.status === 'in_progress'), [allBlocks]);
  const recentHistory = useMemo(
    () => records
      .filter((record) => record.event === 'completed')
      .slice(-20)
      .flatMap((record) => {
        const task = tasks.find((item) => item.id === record.taskId);
        if (!task) return [];
        return [{
          taskTitle: task.title,
          estimatedMinutes: task.estimatedMinutes,
          actualMinutes: Number(record.metadata?.actualMinutes ?? 0),
          completedAt: record.occurredAt,
        }];
      }),
    [records, tasks],
  );

  useLayoutEffect(() => {
    const conversation = conversationRef.current;
    if (!conversation || queriedMessages === undefined || queriedProposals === undefined) return;
    // Direct placement avoids a stale smooth-scroll target after phone/keyboard resizing.
    followLatest.current = true;
    conversation.scrollTo({ top: conversation.scrollHeight, behavior: 'instant' });
  }, [messages, proposals, mode, queriedMessages, queriedProposals]);

  useEffect(() => {
    const conversation = conversationRef.current;
    if (!conversation) return;
    const onScroll = () => {
      followLatest.current = conversation.scrollHeight - conversation.clientHeight - conversation.scrollTop < 48;
    };
    const observer = new ResizeObserver(() => {
      if (followLatest.current) conversation.scrollTo({ top: conversation.scrollHeight, behavior: 'instant' });
    });
    observer.observe(conversation);
    conversation.addEventListener('scroll', onScroll, { passive: true });
    return () => { observer.disconnect(); conversation.removeEventListener('scroll', onScroll); };
  }, [mode]);

  useEffect(() => {
    if (requestedMode !== 'manual' && requestedMode !== 'chat' && requestedMode !== 'plan') return;
    setMode(requestedMode);
    navigate('/alice', { replace: true, state: null });
  }, [requestedMode, navigate]);

  const sendMessage = useCallback(async (rawContent: string, intent: 'chat' | 'plan' | 'diary' = mode === 'plan' ? 'plan' : 'chat') => {
    const content = rawContent.trim();
    if (!content || sendLock.current) return;
    if (intent === 'chat' && /(?:写|生成).{0,10}日记/.test(content) && !/不要|不想|别|昨天|昨日|前天/.test(content)) intent = 'diary';
    sendLock.current = true;
    const planningId = activePlanningId.current ?? crypto.randomUUID();
    if (intent !== 'diary' || draft.trim() === content) setDraft('');
    setSending(true);
    try {
      const userMessage = await addMessage('user', content);
      await db.messages.update(userMessage.id, { interaction: intent, personaId: preferences.personaId });
      if (intent !== 'plan') {
        const day = dateInTimezone(new Date(), preferences.timezone);
        const history = intent === 'diary' ? messages.filter((item) => dateInTimezone(new Date(item.createdAt), preferences.timezone) === day) : messages;
        let memory = preferences.conversationMemory;
        if (intent === 'chat') {
          const chatHistory = [...history.filter((item) => item.interaction !== 'plan' && item.interaction !== 'diary'), userMessage];
          const charCount = chatHistory.reduce((sum, item) => sum + item.content.length, 0);
          const through = memory?.through;
          const unsummarized = chatHistory.filter((item) => !through || item.createdAt > through);
          const shouldCompact = chatHistory.length > MEMORY_TRIGGER_MESSAGES || charCount > MEMORY_TRIGGER_CHARS;
          if (shouldCompact && unsummarized.length > MEMORY_KEEP_MESSAGES) {
            const compacted = unsummarized.slice(0, -MEMORY_KEEP_MESSAGES);
            try {
              const memoryResponse = await requestConversationResponse({
                purpose: 'memory', message: '请按记忆技能浓缩这些对话，供下一轮继续聊天。', day,
                dayContext: {}, preferences, recentMessages: compacted,
                memorySummary: memory?.summary,
              });
              memory = { summary: memoryResponse.reply.trim(), through: compacted.at(-1)!.createdAt,
                updatedAt: new Date().toISOString(), personaId: preferences.personaId };
              await db.preferences.update('default', { conversationMemory: memory });
            } catch {
              // Memory is an optimization; a failed compaction must not block chat.
            }
          }
        }
        const response = await requestConversationResponse({ purpose: intent, message: content, day,
          dayContext: buildDayContext(day, preferences.timezone, tasks, allBlocks, records), preferences,
          recentMessages: (intent === 'chat' ? history.filter((item) => item.interaction !== 'plan' && item.interaction !== 'diary').slice(-MEMORY_KEEP_MESSAGES) : history.filter((item) => item.interaction !== 'plan' && item.interaction !== 'diary')).map((item) => item),
          memorySummary: intent === 'chat' ? memory?.summary : undefined,
        });
        const note = intent === 'diary' ? await saveDiary(response.reply, day, preferences.personaId) : undefined;
        const reply = await addMessage('assistant', note ? `日记写好了，《${note.title}》和插画已存入便签。` : response.reply, response.provider);
        await db.messages.update(reply.id, { interaction: intent, personaId: preferences.personaId, ...(note ? { noteId: note.id } : {}) });
        return;
      }
      const response = await requestAssistantResponse({
        message: content,
        preferences,
        recentMessages: [...messages.filter((item) => item.interaction === 'plan' || (!item.interaction && item.channel !== 'analysis')), userMessage],
        scheduleSummary,
        apiBaseUrl: preferences.apiBaseUrl,
        recentHistory,
      });
      const qualityNotes = [
        response.follow_up_questions?.length
          ? `\n\n我还需要确认：\n${response.follow_up_questions.map((question) => `· ${question}`).join('\n')}`
          : '',
        response.warnings?.length
          ? `\n\n需要留意：\n${response.warnings.map((warning) => `· ${warning}`).join('\n')}`
          : '',
        response.suggested_steps?.length && !response.proposals?.some((proposal) => proposal.kind === 'breakdown')
          ? `\n\n可以先拆成：\n${response.suggested_steps.map((step) => `· ${step.title}（约 ${step.estimated_minutes} 分钟）`).join('\n')}`
          : '',
      ].join('');
      const assistantMessage = await addMessage('assistant', `${response.reply}${qualityNotes}`, response.provider);
      await db.messages.update(assistantMessage.id, { interaction: 'plan', personaId: preferences.personaId });
      await storeProposals(assistantMessage.id, response.proposals ?? [], db, planningId);
      activePlanningId.current = response.follow_up_questions?.length ? planningId : undefined;
    } catch (error) {
      await addMessage(
        'assistant',
        error instanceof Error ? error.message : '小记忆 服务暂时不可用。本地功能不受影响。',
        'local-fallback',
      );
    } finally {
      setSending(false);
      sendLock.current = false;
    }
  }, [messages, preferences, recentHistory, scheduleSummary, mode, tasks, allBlocks, records, setDraft, draft]);

  const autoPrompt = (location.state as { autoPrompt?: string } | null)?.autoPrompt;
  useEffect(() => {
    if (!autoPrompt || handledAutoPrompt.current === autoPrompt) return;
    handledAutoPrompt.current = autoPrompt;
    navigate('/alice', { replace: true, state: null });
    setMode('plan');
    void sendMessage(autoPrompt, 'plan');
  }, [autoPrompt, navigate, sendMessage]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await sendMessage(draft);
  }

  async function previewManual(event: FormEvent) {
    event.preventDefault();
    if (manualBusy) return;
    setManualBusy(true);
    setManualStatus('');
    try {
      await createManualScheduleProposal(
        manualTitle,
        new Date(`${manualDate}T${manualTime}:00`),
        manualMinutes,
        preferences.timezone,
        manualDaily,
      );
      setManualTitle('');
      setManualComposerOpen(false);
    } catch (error) {
      setManualStatus(error instanceof Error ? error.message : '无法预览安排，请检查时间。');
    } finally {
      setManualBusy(false);
    }
  }

  async function confirm(id: string, mode: 'all' | 'first' = 'all') {
    try {
      setProposalErrors((state) => ({ ...state, [id]: '' }));
      const result = await confirmProposal(id, preferences.timezone, db, mode);
      if (proposals.some((proposal) => proposal.id === id && proposal.messageId === 'manual-input')) {
        setManualStatus(result.kind === 'recurrence' ? '重复安排已保存。' : '安排已保存。');
        return;
      }
      const message = result.kind === 'breakdown'
        ? (mode === 'first'
          ? '第一步已经保存到本地日程。先从这一小步开始。'
          : `已经把 ${result.createdTaskCount} 个步骤保存到本地日程。到时间时，我们从第一步开始。`)
        : '已经保存到本地日程。到时间时，我们从第一步开始。';
      await addMessage('assistant', message, 'local');
    } catch (error) {
      setProposalErrors((state) => ({
        ...state,
        [id]: error instanceof Error ? error.message : '无法确认这个草案。',
      }));
    }
  }

  async function updateBreakdown(id: string, payload: BreakdownProposalPayload) {
    await updateBreakdownProposal(id, payload);
  }

  async function updateRecurrence(id: string, payload: RecurrenceProposalPayload) {
    await updateRecurrenceProposal(id, payload);
  }

  async function reject(id: string) {
    try {
      await rejectProposal(id);
    } catch (error) {
      setProposalErrors((state) => ({
        ...state,
        [id]: error instanceof Error ? error.message : '无法处理这个草案。',
      }));
    }
  }

  return (
    <div className={`assistant-page${mode === 'manual' ? ' manual-mode' : ''}`}>
      <header className="assistant-header">
        <div className={`assistant-avatar persona-${preferences.personaId}`}>
          {preferences.personaId === 'alice' ? 'A' : <BigFishAvatar />}
        </div>
        <div>
          <h1>{preferences.personaId === 'alice' ? 'Alice' : '大肥鱼'}</h1>
          <p><span className="status-dot" /> 本地数据 · {preferences.expressionStyle === 'warm' ? '温和模式' : '自定义模式'}</p>
        </div>
        <div className="assistant-mode-switch" role="group" aria-label="规划方式">
          <button type="button" className={mode === 'chat' ? 'active' : ''} aria-pressed={mode === 'chat'} onClick={() => setMode('chat')}><MessageCircle size={15} /> 对话</button>
          <button type="button" className={mode === 'plan' ? 'active' : ''} aria-pressed={mode === 'plan'} onClick={() => setMode('plan')}>安排</button>
          <button type="button" className={mode === 'manual' ? 'active' : ''} aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}><CalendarDays size={15} /> 手动</button>
        </div>
      </header>

      {mode !== 'manual' ? <><div className="conversation" ref={conversationRef} aria-live="polite" role="region" aria-label="聊天记录" tabIndex={0}>
        {messages.length === 0 && (
          <section className="welcome-message">
            {preferences.personaId === 'whale_girl' ? <img className="big-fish-welcome-art" src={bigFishImages.planning} alt="" /> : <Sparkles size={22} />}
            <h2>{mode === 'plan' ? '想安排什么？' : '今天想聊些什么？'}</h2>
            <div className="suggestion-list">
              {(mode === 'plan' ? suggestions : ['陪我聊一会儿', '聊聊今天最难忘的事']).map((suggestion) => (
                <button key={suggestion} type="button" disabled={sending} onClick={() => android ? void sendMessage(suggestion) : setDraft(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          </section>
        )}

        {messages.map((message) => (
          <div key={message.id} className={`message-row ${message.role}`}>
            {(message.personaId ?? preferences.personaId) === 'whale_girl' && message.role === 'assistant' && <BigFishAvatar className="big-fish-message-avatar" />}
            <div className="message-bubble">
              <CharacterText content={message.content} />
              {message.noteId && <button className="button secondary small" type="button" onClick={() => navigate(`/notes/${message.noteId}`)}>查看日记</button>}
              <span>
                {new Date(message.createdAt).toLocaleTimeString('zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        ))}

        {chatProposals.map((proposal) => (
          <div className="message-row assistant" key={proposal.id}>
            <ProposalCard
              proposal={proposal}
              bigFish={preferences.personaId === 'whale_girl'}
              onConfirm={(mode) => confirm(proposal.id, mode)}
              onReject={() => reject(proposal.id)}
              onUpdateBreakdown={(payload) => updateBreakdown(proposal.id, payload)}
              onUpdateRecurrence={(payload) => updateRecurrence(proposal.id, payload)}
              timezone={preferences.timezone}
              error={proposalErrors[proposal.id]}
            />
          </div>
        ))}
        {sending && <div className="typing-indicator"><span /><span /><span /></div>}
      </div>

      <form className="composer chat-composer" onSubmit={submit}>
        <button type="button" className="diary-trigger" aria-label="写今天日记" title="根据今天的任务和对话写日记" disabled={sending || queriedScheduleSummary === undefined || queriedMessages === undefined || queriedTasks === undefined || queriedRecords === undefined} onClick={() => void sendMessage('请根据今天的任务记录和我们的聊天写一篇日记。', 'diary')}><BookOpen size={20} /></button>
        <textarea
          aria-label="给 Alice 发消息"
          placeholder={mode === 'plan' ? '说说你想安排的事…' : preferences.personaId === 'whale_girl' ? '和大肥鱼说说…' : '和 Alice 说说…'}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={1}
          maxLength={4000}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button className="send-button" type="submit" disabled={!draft.trim() || sending} aria-label="发送">
          <ArrowUp size={20} />
        </button>
      </form>
      </> : <div className="manual-planning">
        {manualComposerOpen ? <form className="manual-plan-form" onSubmit={(event) => void previewManual(event)}>
          <label className="manual-title-field"><span>任务名称</span><input aria-label="手动任务名称" maxLength={200} value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} placeholder="要做什么？" /></label>
          <div className="manual-field-group"><strong>日期</strong><div className="manual-choice-row">
            {[[format(new Date(), 'yyyy-MM-dd'), '今天'], [format(addDays(new Date(), 1), 'yyyy-MM-dd'), '明天']].map(([value, label]) => <button key={value} type="button" className={manualDate === value ? 'active' : ''} onClick={() => setManualDate(value)}>{label}</button>)}
            <label className={`manual-picker${manualDate !== format(new Date(), 'yyyy-MM-dd') && manualDate !== format(addDays(new Date(), 1), 'yyyy-MM-dd') ? ' active' : ''}`}><CalendarDays size={16} /><span>{manualDate === format(new Date(), 'yyyy-MM-dd') || manualDate === format(addDays(new Date(), 1), 'yyyy-MM-dd') ? '其他' : format(new Date(`${manualDate}T12:00:00`), 'M/d')}</span><input aria-label="手动安排日期" type="date" value={manualDate} onChange={(event) => setManualDate(event.target.value)} /></label>
          </div></div>
          <div className="manual-field-group"><strong>开始时间</strong><div className="manual-choice-row">
            {['09:00', '14:00', '20:00'].map((value) => <button key={value} type="button" className={!manualCustomTime && manualTime === value ? 'active' : ''} onClick={() => { setManualTime(value); setManualCustomTime(false); }}>{value}</button>)}
            <label className={`manual-picker manual-time-picker${manualCustomTime ? ' active' : ''}`}><span>{manualCustomTime ? manualTime : '其他'}</span><input aria-label="手动安排时间" type="time" value={manualTime} onChange={(event) => { setManualTime(event.target.value); setManualCustomTime(true); }} /></label>
          </div></div>
          <div className="manual-field-group"><strong>时长</strong><div className="manual-choice-row">
            {[25, 30, 60].map((minutes) => <button key={minutes} type="button" className={!manualCustomDuration && manualMinutes === minutes ? 'active' : ''} onClick={() => { setManualMinutes(minutes); setManualCustomDuration(false); }}>{minutes} 分钟</button>)}
            {manualCustomDuration ? <label className="manual-duration"><input aria-label="自定义任务时长" type="number" min={5} max={1440} step={5} value={manualMinutes} onChange={(event) => setManualMinutes(Number(event.target.value))} autoFocus /><span>分钟</span></label> : <button type="button" onClick={() => setManualCustomDuration(true)}>其他</button>}
          </div></div>
          <button className={`manual-repeat${manualDaily ? ' active' : ''}`} type="button" aria-pressed={manualDaily} onClick={() => setManualDaily(!manualDaily)}>每天重复 {manualDaily ? '✓' : '+'}</button>
          <button className="button primary manual-preview-button" type="submit" disabled={manualBusy || !manualTitle.trim()}>{manualBusy ? '生成中…' : '预览安排'}</button>
        </form> : null}
        {manualStatus && <p className="manual-status" role="status">{manualStatus}</p>}
        {manualProposals.length > 0 && <section className="manual-proposals" aria-label="待确认的手动安排"><h2>待确认</h2>{manualProposals.map((proposal) => <ProposalCard key={proposal.id} bigFish={preferences.personaId === 'whale_girl'} proposal={proposal} onConfirm={(confirmMode) => confirm(proposal.id, confirmMode)} onReject={() => reject(proposal.id)} onUpdateRecurrence={(payload) => updateRecurrence(proposal.id, payload)} timezone={preferences.timezone} error={proposalErrors[proposal.id]} />)}</section>}
        {!manualComposerOpen && <button className="mobile-add-trigger manual-new-trigger" type="button" onClick={() => { setManualComposerOpen(true); setManualStatus(''); }}><Plus size={18} /> 再添加一项</button>}
      </div>}
    </div>
  );
}
