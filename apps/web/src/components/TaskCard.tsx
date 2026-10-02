import { Check, Clock3, Play, RotateCcw } from 'lucide-react';

import type { CalendarBlock } from '../domain/types';

interface TaskCardProps {
  block: CalendarBlock;
  onStart: () => void;
  onComplete: () => void;
  onPostpone: () => void;
}

export function TaskCard({ block, onStart, onComplete, onPostpone }: TaskCardProps) {
  const start = new Date(block.startAt);
  const end = new Date(block.endAt);
  const statusLabel = {
    planned: '待开始',
    in_progress: '进行中',
    completed: '已完成',
    cancelled: '已取消',
  }[block.status];

  return (
    <article className={`task-card status-${block.status}`}>
      <div className="time-rail">
        <strong>{start.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</strong>
        <span>{end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div className="task-body">
        <div className="task-heading">
          <h3>{block.title}</h3>
          <span className="status-pill">{statusLabel}</span>
        </div>
        <p>
          <Clock3 size={15} />
          {Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000))} 分钟
        </p>
        {block.status !== 'completed' && block.status !== 'cancelled' && (
          <div className="task-actions">
            {block.status === 'planned' && (
              <button className="button primary small" onClick={onStart} type="button">
                <Play size={15} fill="currentColor" /> 开始
              </button>
            )}
            <button className="button ghost small" onClick={onComplete} type="button">
              <Check size={16} /> 完成
            </button>
            <button className="button ghost small" onClick={onPostpone} type="button">
              <RotateCcw size={15} /> 推迟10分钟
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

