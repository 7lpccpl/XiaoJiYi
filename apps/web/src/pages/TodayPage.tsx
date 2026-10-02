import { useLiveQuery } from 'dexie-react-hooks';
import { format, isSameDay } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { ArrowRight, Plus } from 'lucide-react';
import { type CSSProperties, type FormEvent, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { TaskCard } from '../components/TaskCard';
import { calculateMetrics } from '../analytics/metrics';
import { db, defaultPreferences } from '../db/database';
import { completeBlock, postponeBlock, quickAddToday, startBlock } from '../db/operations';
import { useUiStore } from '../state/ui';

export function TodayPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  useUiStore((state) => state.refreshNonce);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const queriedBlocks = useLiveQuery(() => db.calendarBlocks.orderBy('startAt').toArray(), []);
  const queriedTasks = useLiveQuery(() => db.tasks.toArray(), []);
  const queriedRecords = useLiveQuery(() => db.executionRecords.toArray(), []);
  const blocks = useMemo(() => queriedBlocks ?? [], [queriedBlocks]);
  const tasks = useMemo(() => queriedTasks ?? [], [queriedTasks]);
  const records = useMemo(() => queriedRecords ?? [], [queriedRecords]);
  const todayBlocks = useMemo(
    () => blocks.filter((block) => isSameDay(new Date(block.startAt), new Date())),
    [blocks],
  );
  const metrics = useMemo(() => calculateMetrics(tasks, blocks, records), [tasks, blocks, records]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    await quickAddToday(title, preferences.timezone);
    setTitle('');
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <span className="eyebrow">{format(new Date(), 'M月d日 EEEE', { locale: zhCN })}</span>
          <h1>今天，先做好一件事。</h1>
          <p>不必把一切都安排完，只需要让下一步足够清楚。</p>
        </div>
        <button className="button secondary" onClick={() => navigate('/alice')} type="button">
          和 Alice 规划 <ArrowRight size={17} />
        </button>
      </header>

      <section className="today-overview">
        <div className="progress-orb" style={{ '--progress': `${metrics.completionRate * 360}deg` } as CSSProperties}>
          <div>
            <strong>{Math.round(metrics.completionRate * 100)}%</strong>
            <span>今日完成</span>
          </div>
        </div>
        <div>
          <span className="eyebrow">今日节奏</span>
          <h2>{todayBlocks.length ? `${todayBlocks.length} 个时间块，保持轻盈。` : '今天还没有安排。'}</h2>
          <p>{metrics.postponed ? `已经推迟 ${metrics.postponed} 次，可以考虑把下一步再缩小。` : '完成后再决定下一件事。'}</p>
        </div>
      </section>

      <form className="quick-add" onSubmit={submit}>
        <Plus size={20} />
        <input
          aria-label="快速添加今天的任务"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="快速加入今天，默认25分钟……"
        />
        <button className="button primary small" type="submit" disabled={!title.trim()}>
          加入今天
        </button>
      </form>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <span className="eyebrow">时间线</span>
            <h2>今天的安排</h2>
          </div>
          <span className="count-badge">{todayBlocks.length}</span>
        </div>
        <div className="task-list">
          {todayBlocks.length ? (
            todayBlocks.map((block) => (
              <TaskCard
                key={block.id}
                block={block}
                onStart={() => void startBlock(block.id)}
                onComplete={() => void completeBlock(block.id)}
                onPostpone={() => void postponeBlock(block.id)}
              />
            ))
          ) : (
            <div className="empty-state">
              <div className="empty-symbol">○</div>
              <h3>留白也是计划的一部分</h3>
              <p>快速加入一个25分钟任务，或让 Alice 帮你找到合适时间。</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
