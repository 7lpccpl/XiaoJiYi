import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, CheckCircle2, Clock3, RotateCcw, Target } from 'lucide-react';
import { useMemo } from 'react';

import { calculateMetrics } from '../analytics/metrics';
import { db } from '../db/database';
import { useUiStore } from '../state/ui';

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function AnalysisPage() {
  useUiStore((state) => state.refreshNonce);
  const queriedTasks = useLiveQuery(() => db.tasks.toArray(), []);
  const queriedBlocks = useLiveQuery(() => db.calendarBlocks.toArray(), []);
  const queriedRecords = useLiveQuery(() => db.executionRecords.toArray(), []);
  const tasks = useMemo(() => queriedTasks ?? [], [queriedTasks]);
  const blocks = useMemo(() => queriedBlocks ?? [], [queriedBlocks]);
  const records = useMemo(() => queriedRecords ?? [], [queriedRecords]);
  const metrics = useMemo(() => calculateMetrics(tasks, blocks, records), [tasks, blocks, records]);

  const cards = [
    { label: '完成率', value: percent(metrics.completionRate), detail: `${metrics.completed}/${metrics.planned} 个时间块`, icon: CheckCircle2 },
    { label: '按时开始', value: percent(metrics.onTimeStartRate), detail: `共开始 ${metrics.started} 次`, icon: Target },
    { label: '平均延迟', value: `${Math.round(metrics.averageStartDelayMinutes)} 分钟`, detail: '按计划时间计算', icon: Clock3 },
    { label: '推迟次数', value: String(metrics.postponed), detail: '不是失败，是调整信号', icon: RotateCcw },
  ];

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <span className="eyebrow">本地分析</span>
          <h1>看见模式，不评价人格。</h1>
          <p>所有指标都在当前设备计算。Alice 只根据真实记录提供建议。</p>
        </div>
      </header>

      <section className="metrics-grid">
        {cards.map(({ label, value, detail, icon: Icon }) => (
          <article className="metric-card" key={label}>
            <div className="metric-icon"><Icon size={19} /></div>
            <span>{label}</span>
            <strong>{value}</strong>
            <p>{detail}</p>
          </article>
        ))}
      </section>

      <section className="insight-card">
        <div className="insight-label"><ArrowUpRight size={18} /> Alice 的观察</div>
        {metrics.planned === 0 ? (
          <>
            <h2>先积累一些真实记录。</h2>
            <p>完成几个时间块后，这里会展示开始延迟、推迟和时长估计的变化。</p>
          </>
        ) : metrics.postponed > metrics.completed ? (
          <>
            <h2>启动成本可能比任务本身更值得关注。</h2>
            <p>推迟次数暂时高于完成次数。下次可以先安排一个10分钟版本，而不是再次整体后移。</p>
          </>
        ) : (
          <>
            <h2>当前计划正在形成可执行节奏。</h2>
            <p>继续记录真实开始时间。数据足够后，Alice 会帮助调整更合适的时间和时长。</p>
          </>
        )}
      </section>

      <section className="privacy-strip">
        <div className="status-dot" />
        <p><strong>本地计算：</strong>这些统计没有发送到服务器。</p>
      </section>
    </div>
  );
}
