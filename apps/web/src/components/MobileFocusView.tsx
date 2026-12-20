import { Check, Clock3, Play, X } from 'lucide-react';

import type { CalendarBlock } from '../domain/types';
import { bigFishImages } from '../theme';

interface MobileFocusViewProps {
  block: CalendarBlock;
  elapsedSeconds: number;
  firstAction?: string;
  error?: string;
  bigFish?: boolean;
  onClose: () => void;
  onComplete: () => void;
  onStart: () => void;
}

export function MobileFocusView({ block, elapsedSeconds, firstAction, error, bigFish = false, onClose, onComplete, onStart }: MobileFocusViewProps) {
  const time = (value: string) => new Date(value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;
  const duration = Math.max(60, (Date.parse(block.endAt) - Date.parse(block.startAt)) / 1000);
  const elapsed = `${hours ? `${String(hours).padStart(2, '0')}:` : ''}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const circumference = 2 * Math.PI * 108;
  const progress = Math.min(1, elapsedSeconds / duration);

  return <div className="mobile-focus-page">
    <header className="mobile-focus-header"><h1>专注</h1><button className="mobile-round-button" aria-label="退出专注" type="button" onClick={onClose}><X size={22} /></button></header>
    <section className="mobile-focus-content" aria-label="当前专注任务">
      <div className="mobile-focus-task"><h2>{block.title}</h2><p><Clock3 size={15} /> {time(block.startAt)}–{time(block.endAt)}</p></div>
      <div className="mobile-focus-clock" role="timer" aria-label="专注计时">
        <svg viewBox="0 0 240 240" aria-hidden="true"><circle className="mobile-focus-track" cx="120" cy="120" r="108" /><circle className="mobile-focus-arc" cx="120" cy="120" r="108" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} />{progress > 0 && <circle className="mobile-focus-tip" cx={120 + 108 * Math.cos(2 * Math.PI * progress)} cy={120 + 108 * Math.sin(2 * Math.PI * progress)} r="4.5" />}</svg>
        <div><strong>{elapsed}</strong><span>已专注</span></div>
        {bigFish && <img className="big-fish-focus-art" src={bigFishImages.working} alt="" />}
      </div>
      {firstAction && <p className="mobile-focus-first-action">{firstAction}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="mobile-focus-actions">
        {block.status === 'planned' ? <button className="button primary" type="button" onClick={onStart}><Play size={20} fill="currentColor" /> 开始专注</button>
          : <button className="button primary" type="button" onClick={onComplete}><Check size={22} /> 完成任务</button>}
        <button className="button ghost" type="button" onClick={onClose}>返回任务</button>
      </div>
    </section>
  </div>;
}
