import { Check, Clock3, Play, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { CalendarBlock } from '../domain/types';

interface TaskCardProps {
  block: CalendarBlock;
  onStart: () => void;
  onComplete: () => void;
  onPostpone: () => void;
  onReschedule?: () => void;
  startedAt?: string;
  startLabel?: string;
  mobile?: boolean;
  featured?: boolean;
  readOnly?: boolean;
  onMore?: () => void;
}

function formatElapsed(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return [hours, minutes, remainingSeconds].map((value) => String(value).padStart(2, '0')).join(':');
}

export function TaskCard({ block, onStart, onComplete, onPostpone, onReschedule, startedAt, startLabel = '开始', mobile = false, featured = false, readOnly = false, onMore }: TaskCardProps) {
  const start = new Date(block.startAt);
  const end = new Date(block.endAt);
  const [now, setNow] = useState(() => Date.now());
  const isTiming = block.status === 'in_progress' && Boolean(startedAt);

  useEffect(() => {
    if (!isTiming) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isTiming, startedAt]);

  const elapsedSeconds = startedAt ? Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)) : 0;
  const statusLabel = {
    planned: '待开始',
    in_progress: '进行中',
    completed: '已完成',
    cancelled: '已取消',
    missed: '已错过',
  }[block.status];

  if (mobile) return (
    <article className={`task-card today-mobile-task status-${block.status}${featured ? ' is-featured' : ''}`}>
      <button className="today-mobile-task-main" type="button" aria-label={`查看任务：${block.title}`} onClick={onMore}>
        <strong title={block.title}>{block.title}</strong>
        <span className="today-mobile-task-time">
          <Clock3 size={14} aria-hidden="true" />
          {block.status === 'missed' && `${start.getMonth() + 1}/${start.getDate()} · `}
          {start.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}–{end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </button>
      <div className="today-mobile-task-side">
        {block.status === 'completed' && <span className="today-mobile-done" aria-label="已完成"><Check size={17} /></span>}
        {!readOnly && block.status === 'planned' && <button className="today-mobile-task-start" type="button" aria-label={featured ? '开始专注' : startLabel} onClick={onStart}><Play size={17} fill="currentColor" />{featured && '开始专注'}</button>}
        {!readOnly && block.status === 'in_progress' && <button className="today-mobile-task-start" type="button" onClick={onStart}><Play size={15} fill="currentColor" /> 继续专注</button>}
        {block.status === 'missed' && onReschedule && <button className="today-mobile-task-start" type="button" aria-label="重新安排" onClick={onReschedule}><RotateCcw size={18} /></button>}
      </div>
    </article>
  );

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
        {isTiming && <div className="focus-timer" role="timer" aria-label="专注计时">
          <Clock3 size={15} />
          <span>专注计时</span>
          <strong>{formatElapsed(elapsedSeconds)}</strong>
        </div>}
        {block.status !== 'completed' && block.status !== 'cancelled' && (
          <div className="task-actions">
            {block.status === 'planned' && (
              <button className="button primary small" onClick={onStart} type="button">
                <Play size={15} fill="currentColor" /> {startLabel}
              </button>
            )}
            {block.status !== 'missed' && (
              <>
                <button className="button ghost small" onClick={onComplete} type="button">
                  <Check size={16} /> 完成
                </button>
                {block.status === 'planned' && <button className="button ghost small" onClick={onPostpone} type="button">
                  <RotateCcw size={15} /> 推迟10分钟
                </button>}
              </>
            )}
            {block.status === 'missed' && onReschedule && (
              <button className="button primary small" onClick={onReschedule} type="button">
                <RotateCcw size={15} /> 重新安排10分钟后
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
