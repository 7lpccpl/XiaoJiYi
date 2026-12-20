import { CalendarPlus2, Check, ListTree, Merge, Pencil, Plus, Repeat2, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type {
  BreakdownProposalPayload,
  AdjustSchedulePayload,
  ShiftGroupPayload,
  BreakdownStepDraft,
  RecurrenceProposalPayload,
  RecurrenceRuleDraft,
  StoredProposal,
} from '../domain/types';
import { addCalendarDays, dateInTimezone, expandRecurrencePlan } from '../domain/recurrence';
import { isAndroidApp } from '../platform';
import { bigFishImages } from '../theme';

interface ProposalCardProps {
  proposal: StoredProposal;
  onConfirm: (mode?: 'all' | 'first') => Promise<void> | void;
  onReject: () => Promise<void> | void;
  onUpdateBreakdown?: (payload: BreakdownProposalPayload) => Promise<void>;
  onUpdateRecurrence?: (payload: RecurrenceProposalPayload) => Promise<void>;
  timezone?: string;
  error?: string;
  bigFish?: boolean;
}

export function ProposalCard(props: ProposalCardProps) {
  if (props.proposal.status !== 'pending') return null;
  if (props.proposal.kind === 'breakdown') return <BreakdownCard {...props} />;
  if (props.proposal.kind === 'recurrence') return <RecurrenceCard {...props} />;
  return <ScheduleProposalCard {...props} />;
}

function ScheduleProposalCard({ proposal, onConfirm, onReject, error, bigFish = false }: ProposalCardProps) {
  const android = isAndroidApp();
  const payload = proposal.payload as {
    title?: string;
    start_at?: string;
    end_at?: string;
    rationale?: string;
  };
  const start = payload.start_at ? new Date(payload.start_at) : null;
  const end = payload.end_at ? new Date(payload.end_at) : null;
  const moves = (proposal.kind === 'adjust_schedule' || proposal.kind === 'shift_group')
    ? (proposal.payload as unknown as AdjustSchedulePayload | ShiftGroupPayload).moves : [];
  const showRationale = Boolean(payload.rationale && payload.rationale !== '手动安排');

  return (
    <article className="proposal-card">
      <div className="proposal-icon"><CalendarPlus2 size={20} /></div>
      <div className="proposal-content">
        {bigFish && <img className="big-fish-proposal-art" src={bigFishImages.planning} alt="" />}
        {bigFish && android && <span className="eyebrow">待确认</span>}
        {!android && <span className="eyebrow">等待你的确认</span>}
        <h3>{payload.title || '日程变更草案'}</h3>
        {start && end && (
          <p className="proposal-time">
            <span className="proposal-date">{start.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })}</span>
            <span className="proposal-time-separator"> · </span>
            <span className="proposal-hours">{start.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}–{end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
          </p>
        )}
        {android && (showRationale || moves.length > 0) && <details className="mobile-proposal-details"><summary>{moves.length ? `查看 ${moves.length} 项时间调整` : '查看安排依据'}</summary>
          {payload.rationale && <p className="muted">{payload.rationale}</p>}
          {moves.length > 0 && <ul className="proposal-moves">{moves.map((move) => <li key={move.block_id}>
            {move.title || '原日程'}：{new Date(move.from_start_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} → {new Date(move.start_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}–{new Date(move.end_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </li>)}</ul>}
        </details>}
        {!android && payload.rationale && <p className="muted">{payload.rationale}</p>}
        {!android && moves.length > 0 && <ul className="proposal-moves">{moves.map((move) => <li key={move.block_id}>
          {move.title || '原日程'}：{new Date(move.from_start_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} → {new Date(move.start_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}–{new Date(move.end_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
        </li>)}</ul>}
        {error && <p className="inline-error">{error}</p>}
        <div className="proposal-actions">
          <button className="button secondary small" onClick={() => void onConfirm()} type="button">
            <Check size={16} /> 确认安排
          </button>
          <button className="button secondary small" onClick={() => void onReject()} type="button">
            <X size={16} /> 暂不安排
          </button>
        </div>
      </div>
    </article>
  );
}

const weekLabels = ['一', '二', '三', '四', '五', '六', '日'];

function RecurrenceCard({ proposal, onConfirm, onReject, onUpdateRecurrence, timezone = 'Asia/Shanghai', error }: ProposalCardProps) {
  const android = isAndroidApp();
  const source = proposal.payload as unknown as RecurrenceProposalPayload;
  const [draft, setDraft] = useState<RecurrenceProposalPayload>(source);
  const [localError, setLocalError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(!android);
  useEffect(() => { setDraft(source); setLocalError(''); }, [source]);

  const today = dateInTimezone(new Date(), timezone);
  const preview = useMemo(() => {
    try {
      const items = expandRecurrencePlan(draft, timezone, 'preview', today, addCalendarDays(today, 30));
      return { items, error: '' };
    } catch (cause) {
      return { items: [], error: cause instanceof Error ? cause.message : '无法预览这张周期草案。' };
    }
  }, [draft, timezone, today]);

  function editPeriod(index: number, changes: Partial<RecurrenceProposalPayload['periods'][number]>) {
    setStatus('');
    setLocalError('');
    setDraft((current) => ({ ...current, periods: current.periods.map((period, i) => i === index ? { ...period, ...changes } : period) }));
  }

  function editRule(periodIndex: number, ruleIndex: number, changes: Partial<RecurrenceRuleDraft>) {
    const period = draft.periods[periodIndex];
    editPeriod(periodIndex, { rules: period.rules.map((rule, i) => i === ruleIndex ? { ...rule, ...changes } : rule) });
  }

  async function save(confirm = false) {
    if (preview.error) { setExpanded(true); setLocalError('请先修正标出的规则；预览恢复后即可保存或确认。'); return; }
    if (!onUpdateRecurrence) { setLocalError('当前页面无法修改周期草案。'); return; }
    setBusy(true);
    setLocalError('');
    setStatus('');
    try {
      await onUpdateRecurrence(draft);
      if (confirm) await onConfirm();
      else setStatus('修改已保存，仍在等待你确认。');
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : '周期草案保存失败。');
    } finally {
      setBusy(false);
    }
  }

  return <article className="proposal-card recurrence-card">
    <div className="proposal-icon"><Repeat2 size={20} /></div>
    <div className="proposal-content">
      {!android && <span className="eyebrow">可编辑的周期草案 · 确认后写入日程</span>}
      {android && <><h3>{draft.title}</h3><span className="mobile-proposal-meta">{draft.periods.length} 个阶段 · 未来 30 天 {preview.items.length} 项</span></>}
      {(!android || expanded) && <label className="recurrence-field"><span>计划名称</span><input aria-label="周期计划名称" maxLength={200} value={draft.title} onChange={(event) => { setLocalError(''); setDraft({ ...draft, title: event.target.value }); }} /></label>}
      {preview.error && <p className="inline-error recurrence-validation" role="alert">{preview.error} 请修改对应规则，预览会自动更新。</p>}
      <button className="button ghost small mobile-proposal-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起详情' : '查看并修改'}</button>
      {expanded && draft.periods.map((period, periodIndex) => <div className={`recurrence-period${preview.error.startsWith(`日期段 ${periodIndex + 1}：`) ? ' invalid' : ''}`} key={periodIndex}>
        <div className="recurrence-period-heading"><strong>日期段 {periodIndex + 1}</strong>{draft.periods.length > 1 && <button type="button" className="icon-button" aria-label={`删除日期段 ${periodIndex + 1}`} onClick={() => setDraft({ ...draft, periods: draft.periods.filter((_, i) => i !== periodIndex) })}><Trash2 size={14} /></button>}</div>
        <label className="recurrence-field"><span>名称</span><input aria-label={`日期段 ${periodIndex + 1} 名称`} value={period.name} maxLength={100} onChange={(event) => editPeriod(periodIndex, { name: event.target.value })} /></label>
        <div className="recurrence-dates"><label className="recurrence-field"><span>开始</span><input aria-label={`日期段 ${periodIndex + 1} 开始`} type="date" value={period.start_date} onChange={(event) => editPeriod(periodIndex, { start_date: event.target.value })} /></label><label className="recurrence-field"><span>结束（可留空）</span><input aria-label={`日期段 ${periodIndex + 1} 结束`} type="date" value={period.end_date ?? ''} onChange={(event) => editPeriod(periodIndex, { end_date: event.target.value || null })} /></label></div>
        {period.rules.map((rule, ruleIndex) => <div className={`recurrence-rule${preview.error.startsWith(`日期段 ${periodIndex + 1} · 重复内容 ${ruleIndex + 1}：`) ? ' invalid' : ''}`} key={ruleIndex}>
          <div className="recurrence-period-heading"><strong>重复内容 {ruleIndex + 1}</strong>{period.rules.length > 1 && <button type="button" className="icon-button" aria-label={`删除重复内容 ${ruleIndex + 1}`} onClick={() => editPeriod(periodIndex, { rules: period.rules.filter((_, i) => i !== ruleIndex) })}><Trash2 size={14} /></button>}</div>
          <label className="recurrence-field"><span>做什么</span><input aria-label={`重复内容 ${ruleIndex + 1} 名称`} maxLength={200} value={rule.title} onChange={(event) => editRule(periodIndex, ruleIndex, { title: event.target.value })} /></label>
          <div className="recurrence-grid">
            <label className="recurrence-field"><span>重复方式</span><select aria-label={`重复内容 ${ruleIndex + 1} 频率`} value={rule.frequency} onChange={(event) => editRule(periodIndex, ruleIndex, { frequency: event.target.value as RecurrenceRuleDraft['frequency'], weekdays: event.target.value === 'weekly' && !rule.weekdays.length ? [1] : rule.weekdays, month_days: event.target.value === 'monthly' && !rule.month_days.length ? [1] : rule.month_days })}><option value="daily">每天 / 每 N 天</option><option value="weekly">每周指定日</option><option value="interval">每隔 N 天</option><option value="monthly">每月指定日</option></select></label>
            <label className="recurrence-field"><span>间隔</span><input aria-label={`重复内容 ${ruleIndex + 1} 间隔`} type="number" min={1} max={30} value={rule.interval} onChange={(event) => editRule(periodIndex, ruleIndex, { interval: Number(event.target.value) })} /></label>
            <label className="recurrence-field"><span>开始时间 {rule.time_source === 'suggested' ? '· Alice 建议' : '· 你已指定'}</span><input aria-label={`重复内容 ${ruleIndex + 1} 时间`} type="time" value={rule.start_time} onChange={(event) => editRule(periodIndex, ruleIndex, { start_time: event.target.value, time_source: 'user' })} /></label>
            <label className="recurrence-field"><span>持续分钟</span><input aria-label={`重复内容 ${ruleIndex + 1} 时长`} type="number" min={5} max={1440} value={rule.duration_minutes} onChange={(event) => editRule(periodIndex, ruleIndex, { duration_minutes: Number(event.target.value) })} /></label>
          </div>
          {rule.frequency === 'weekly' && <div className="recurrence-weekdays" aria-label="选择星期">{weekLabels.map((label, index) => <button key={label} className={`button small ${rule.weekdays.includes(index + 1) ? 'primary' : 'ghost'}`} type="button" aria-label={`星期${label}`} onClick={() => editRule(periodIndex, ruleIndex, { weekdays: rule.weekdays.includes(index + 1) ? rule.weekdays.filter((day) => day !== index + 1) : [...rule.weekdays, index + 1].sort() })}>{label}</button>)}</div>}
          {rule.frequency === 'monthly' && <label className="recurrence-field"><span>每月日期（1–31，不存在的日期跳过）</span><input aria-label={`重复内容 ${ruleIndex + 1} 每月日期`} type="number" min={1} max={31} value={rule.month_days[0] ?? ''} onChange={(event) => editRule(periodIndex, ruleIndex, { month_days: [Number(event.target.value)] })} /></label>}
        </div>)}
        <button className="button ghost small" type="button" disabled={period.rules.length >= 8} onClick={() => editPeriod(periodIndex, { rules: [...period.rules, { title: '新安排', frequency: 'daily', interval: 1, weekdays: [], month_days: [], start_time: '18:00', duration_minutes: 30, time_source: 'suggested' }] })}><Plus size={14} /> 添加重复内容</button>
      </div>)}
      {expanded && <button className="button ghost small" type="button" disabled={draft.periods.length >= 6} onClick={() => setDraft({ ...draft, periods: [...draft.periods, { name: '新日期段', start_date: today, end_date: null, rules: [{ title: '新安排', frequency: 'daily', interval: 1, weekdays: [], month_days: [], start_time: '18:00', duration_minutes: 30, time_source: 'suggested' }] }] })}><Plus size={14} /> 添加日期段</button>}
      {(!android || expanded) && <div className="recurrence-preview"><strong>{preview.error ? '未来 30 天预览 · 请先修正规则' : `未来 30 天预览 · ${preview.items.length} 项`}</strong><ul>{preview.items.slice(0, 5).map((item) => <li key={item.key}>{new Date(item.startAt).toLocaleString('zh-CN', { timeZone: timezone, month: 'numeric', day: 'numeric', weekday: 'short', minute: '2-digit', hour: '2-digit' })} · {item.title}（{item.durationMinutes} 分钟）</li>)}</ul>{!preview.items.length && !preview.error && <span className="muted">这段时间还没有实例；请检查开始日期，未来到期时会继续生成。</span>}{preview.items.length > 5 && <span className="muted">其余安排将在确认后按规则滚动生成。</span>}</div>}
      {(!android || expanded) && draft.periods.some((period) => period.rules.some((rule) => rule.time_source === 'suggested')) && <p className="muted">标为“Alice 建议”的时间尚未由你指定，可直接修改后确认。</p>}
      {(localError || error) && <p className="inline-error" role="alert">{localError || error}</p>}
      {status && <p className="breakdown-status" role="status">{status}</p>}
      <div className="proposal-actions breakdown-actions"><button className="button secondary small" disabled={busy || !!preview.error} type="button" onClick={() => void save(true)}><Check size={16} /> 确认安排</button><button className="button secondary small" disabled={busy} type="button" onClick={() => void onReject()}><X size={16} /> 暂不安排</button><button className="button secondary small" disabled={busy} type="button" onClick={() => void save()}><Pencil size={16} /> 修改安排</button></div>
    </div>
  </article>;
}

function BreakdownCard({ proposal, onConfirm, onReject, onUpdateBreakdown, error }: ProposalCardProps) {
  const android = isAndroidApp();
  const source = proposal.payload as unknown as BreakdownProposalPayload;
  const [title, setTitle] = useState(source.title);
  const [startAt, setStartAt] = useState(toLocalDateTime(source.start_at));
  const [steps, setSteps] = useState<BreakdownStepDraft[]>(source.steps);
  const [localError, setLocalError] = useState('');
  const [localStatus, setLocalStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(!android);
  const totalMinutes = useMemo(
    () => steps.reduce((sum, step) => sum + Number(step.estimated_minutes || 0), 0),
    [steps],
  );

  useEffect(() => {
    setTitle(source.title);
    setStartAt(toLocalDateTime(source.start_at));
    setSteps(source.steps);
  }, [proposal.payload, source.start_at, source.steps, source.title]);

  function updateStep(index: number, changes: Partial<BreakdownStepDraft>) {
    setLocalStatus('');
    setSteps((current) => current.map((step, stepIndex) => (
      stepIndex === index ? { ...step, ...changes } : step
    )));
  }

  function removeStep(index: number) {
    if (steps.length <= 1) return;
    setLocalStatus('');
    setSteps((current) => current.filter((_, stepIndex) => stepIndex !== index));
  }

  function mergeWithNext(index: number) {
    if (!steps[index + 1]) return;
    setLocalStatus('');
    setSteps((current) => current.flatMap((step, stepIndex) => {
      if (stepIndex === index) {
        const next = current[index + 1];
        return [{
          title: `${step.title} / ${next.title}`.slice(0, 200),
          estimated_minutes: step.estimated_minutes + next.estimated_minutes,
        }];
      }
      return stepIndex === index + 1 ? [] : [step];
    }));
  }

  function buildPayload(): BreakdownProposalPayload | null {
    const normalized = steps.map((step) => ({
      title: step.title.trim(),
      estimated_minutes: Number(step.estimated_minutes),
    }));
    if (!title.trim() || !startAt || normalized.some((step) => !step.title)) {
      setLocalError('请填写任务名称、开始时间和每一步的名称。');
      return null;
    }
    if (normalized.some((step) => !Number.isInteger(step.estimated_minutes) || step.estimated_minutes < 5 || step.estimated_minutes > 1440)) {
      setLocalError('每一步预计时长必须是 5–1440 分钟的整数。');
      return null;
    }
    return {
      ...source,
      title: title.trim(),
      start_at: new Date(startAt).toISOString(),
      steps: normalized,
    };
  }

  async function saveDraft(): Promise<BreakdownProposalPayload | null> {
    const payload = buildPayload();
    if (!payload) return null;
    setLocalError('');
    setLocalStatus('');
    setSaving(true);
    try {
      await onUpdateBreakdown?.(payload);
      setLocalStatus('修改已保存，草案仍在等待确认。');
      return payload;
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : '无法保存拆分草案。');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function persistAndConfirm(mode: 'all' | 'first') {
    const payload = await saveDraft();
    if (payload) await onConfirm(mode);
  }

  return (
    <article className="proposal-card breakdown-card">
      <div className="proposal-icon"><ListTree size={20} /></div>
      <div className="proposal-content">
        {!android && <span className="eyebrow">可编辑的拆分草案</span>}
        {android && <><h3>{title}</h3><span className="mobile-proposal-meta">{steps.length} 步 · 约 {totalMinutes} 分钟 · {new Date(source.start_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><button className="button ghost small mobile-proposal-toggle" type="button" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? '收起详情' : '查看并修改'}</button></>}
        {editing && <>
        <label className="breakdown-title">
          <span>总任务</span>
          <input aria-label="拆分任务名称" maxLength={200} value={title} onChange={(event) => { setTitle(event.target.value); setLocalStatus(''); }} />
        </label>
        <label className="breakdown-title">
          <span>开始时间</span>
          <input aria-label="拆分开始时间" type="datetime-local" value={startAt} onChange={(event) => { setStartAt(event.target.value); setLocalStatus(''); }} />
        </label>
        <div className="breakdown-heading">
          <strong>{steps.length} 个步骤 · 共约 {totalMinutes} 分钟</strong>
          <button
            className="button ghost small"
            onClick={() => { setLocalStatus(''); setSteps((current) => [...current, { title: '新的下一步', estimated_minutes: 25 }]); }}
            disabled={steps.length >= 8}
            type="button"
          ><Plus size={14} /> 添加步骤</button>
        </div>
        <ol className="breakdown-steps">
          {steps.map((step, index) => (
            <li key={`${index}-${steps.length}`}>
              <span className="step-index">{index + 1}</span>
              <input
                aria-label={`步骤 ${index + 1} 名称`}
                maxLength={200}
                value={step.title}
                onChange={(event) => updateStep(index, { title: event.target.value })}
              />
              <label className="duration-field">
                <input
                  aria-label={`步骤 ${index + 1} 时长`}
                  type="number"
                  min={5}
                  max={1440}
                  step={5}
                  value={step.estimated_minutes}
                  onChange={(event) => updateStep(index, { estimated_minutes: Number(event.target.value) })}
                />
                <span>分钟</span>
              </label>
              <button
                aria-label={`合并步骤 ${index + 1} 与下一步`}
                className="icon-button"
                disabled={!steps[index + 1] || step.estimated_minutes + (steps[index + 1]?.estimated_minutes ?? 0) > 1440}
                onClick={() => mergeWithNext(index)}
                title="与下一步合并"
                type="button"
              ><Merge size={14} /></button>
              <button
                aria-label={`删除步骤 ${index + 1}`}
                className="icon-button"
                disabled={steps.length <= 1}
                onClick={() => removeStep(index)}
                type="button"
              ><Trash2 size={14} /></button>
            </li>
          ))}
        </ol>
        {!android && <p className="muted">步骤会从开始时间起连续安排。可以直接编辑，再确认安排；也可以先保存修改，稍后决定。</p>}
        </>}
        {(localError || error) && <p className="inline-error">{localError || error}</p>}
        {localStatus && <p className="breakdown-status" role="status">{localStatus}</p>}
        <div className="proposal-actions breakdown-actions">
          <button className="button secondary small" disabled={saving} onClick={() => void persistAndConfirm('all')} type="button">
            <Check size={16} /> 确认安排
          </button>
          <button className="button secondary small" disabled={saving} onClick={() => void onReject()} type="button">
            <X size={16} /> 暂不安排
          </button>
          <button className="button secondary small" disabled={saving} onClick={() => void saveDraft()} type="button">
            <Pencil size={16} /> 修改安排
          </button>
        </div>
      </div>
    </article>
  );
}

function toLocalDateTime(value: string): string {
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
