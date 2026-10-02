import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUp, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import { ProposalCard } from '../components/ProposalCard';
import { db, defaultPreferences } from '../db/database';
import {
  addMessage,
  confirmProposal,
  rejectProposal,
  storeProposals,
} from '../db/operations';
import { requestAssistantResponse } from '../services/alice-api';
import { useUiStore } from '../state/ui';

const suggestions = [
  '明天下午三点安排一个小时学习 AIGC',
  '帮我把今天剩下的事情理清楚',
  '我现在很难开始，先帮我拆小一点',
];

export function AlicePage() {
  const draft = useUiStore((state) => state.assistantDraft);
  const setDraft = useUiStore((state) => state.setDraft);
  useUiStore((state) => state.refreshNonce);
  const [sending, setSending] = useState(false);
  const [proposalErrors, setProposalErrors] = useState<Record<string, string>>({});
  const endRef = useRef<HTMLDivElement>(null);
  const queriedMessages = useLiveQuery(() => db.messages.orderBy('createdAt').toArray(), []);
  const queriedProposals = useLiveQuery(
    () => db.proposals.where('status').equals('pending').sortBy('createdAt'),
    [],
  );
  const messages = useMemo(() => queriedMessages ?? [], [queriedMessages]);
  const proposals = useMemo(() => queriedProposals ?? [], [queriedProposals]);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const scheduleSummary = useLiveQuery(
    () => db.calendarBlocks.where('status').anyOf('planned', 'in_progress').sortBy('startAt'),
    [],
  ) ?? [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, proposals]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setDraft('');
    setSending(true);
    const userMessage = await addMessage('user', content);
    try {
      const response = await requestAssistantResponse({
        message: content,
        preferences,
        recentMessages: [...messages, userMessage],
        scheduleSummary,
      });
      const assistantMessage = await addMessage('assistant', response.reply, response.provider);
      await storeProposals(assistantMessage.id, response.proposals ?? []);
    } catch (error) {
      await addMessage(
        'assistant',
        error instanceof Error ? error.message : 'Alice 服务暂时不可用。本地功能不受影响。',
        'local-fallback',
      );
    } finally {
      setSending(false);
    }
  }

  async function confirm(id: string) {
    try {
      setProposalErrors((state) => ({ ...state, [id]: '' }));
      await confirmProposal(id, preferences.timezone);
      await addMessage('assistant', '已经保存到本地日程。到时间时，我们从第一步开始。', 'local');
    } catch (error) {
      setProposalErrors((state) => ({
        ...state,
        [id]: error instanceof Error ? error.message : '无法确认这个草案。',
      }));
    }
  }

  return (
    <div className="assistant-page">
      <header className="assistant-header">
        <div className="assistant-avatar">A</div>
        <div>
          <h1>Alice</h1>
          <p><span className="status-dot" /> 本地数据 · {preferences.expressionStyle === 'warm' ? '温和模式' : '自定义模式'}</p>
        </div>
      </header>

      <div className="conversation" aria-live="polite">
        {messages.length === 0 && (
          <section className="welcome-message">
            <Sparkles size={22} />
            <h2>把脑海里的事情交给我整理。</h2>
            <p>你只需要说想做什么。我会先给出草案，得到确认后才保存。</p>
            <div className="suggestion-list">
              {suggestions.map((suggestion) => (
                <button key={suggestion} type="button" onClick={() => setDraft(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          </section>
        )}

        {messages.map((message) => (
          <div key={message.id} className={`message-row ${message.role}`}>
            <div className="message-bubble">
              <p>{message.content}</p>
              <span>
                {new Date(message.createdAt).toLocaleTimeString('zh-CN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          </div>
        ))}

        {proposals.map((proposal) => (
          <div className="message-row assistant" key={proposal.id}>
            <ProposalCard
              proposal={proposal}
              onConfirm={() => void confirm(proposal.id)}
              onReject={() => void rejectProposal(proposal.id)}
              error={proposalErrors[proposal.id]}
            />
          </div>
        ))}
        {sending && <div className="typing-indicator"><span /><span /><span /></div>}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={submit}>
        <textarea
          aria-label="给 Alice 发消息"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="告诉 Alice 你想做什么……"
          rows={1}
          onKeyDown={(event) => {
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
    </div>
  );
}
