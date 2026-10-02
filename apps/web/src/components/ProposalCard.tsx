import { CalendarPlus2, Check, X } from 'lucide-react';

import type { StoredProposal } from '../domain/types';

interface ProposalCardProps {
  proposal: StoredProposal;
  onConfirm: () => void;
  onReject: () => void;
  error?: string;
}

export function ProposalCard({ proposal, onConfirm, onReject, error }: ProposalCardProps) {
  if (proposal.status !== 'pending') return null;
  const payload = proposal.payload as {
    title?: string;
    start_at?: string;
    end_at?: string;
    rationale?: string;
  };
  const start = payload.start_at ? new Date(payload.start_at) : null;
  const end = payload.end_at ? new Date(payload.end_at) : null;

  return (
    <article className="proposal-card">
      <div className="proposal-icon">
        <CalendarPlus2 size={20} />
      </div>
      <div className="proposal-content">
        <span className="eyebrow">等待你的确认</span>
        <h3>{payload.title || '日程变更草案'}</h3>
        {start && end && (
          <p className="proposal-time">
            {start.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })}
            {' · '}
            {start.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}–
            {end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </p>
        )}
        {payload.rationale && <p className="muted">{payload.rationale}</p>}
        {error && <p className="inline-error">{error}</p>}
        <div className="proposal-actions">
          <button className="button primary small" onClick={onConfirm} type="button">
            <Check size={16} /> 确认安排
          </button>
          <button className="button ghost small" onClick={onReject} type="button">
            <X size={16} /> 暂不安排
          </button>
        </div>
      </div>
    </article>
  );
}

