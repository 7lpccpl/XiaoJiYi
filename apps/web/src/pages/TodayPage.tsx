import { useLiveQuery } from 'dexie-react-hooks';
import { addDays, addMinutes, format, isSameDay } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { AlarmClock, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronDown, Focus, Play, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { TaskCard } from '../components/TaskCard';
import { ProposalCard } from '../components/ProposalCard';
import { AppDialog } from '../components/AppDialog';
import { MobileFocusView } from '../components/MobileFocusView';
import { BigFishCompanion } from '../components/BigFish';
import { bigFishImages, type BigFishMood } from '../theme';
import { db, defaultPreferences } from '../db/database';
import { completeBlock, confirmProposal, createShiftGroupProposal, deleteTaskBlock, missedAgeMinutes, recoverMissedBlock, rejectProposal, startBlock, updateBlockReminder, updateTaskFirstAction } from '../db/operations';
import type { StoredProposal } from '../domain/types';
import { isAndroidApp } from '../platform';
import { useUiStore } from '../state/ui';
import { requestNativeReminderPermission, syncNativeReminders } from '../services/native-reminders';

const focusStorageKey = 'alice.today.focus.v1';
const restStorageKey = 'alice.today.rest.v1';

interface LocalFocusSession {
  blockId: string;
  commitmentStartedAt: string;
  commitmentMinutes: number;
  lowEnergy: boolean;
  leftAt?: string;
  interruptions: number;
}

function readFocusSession(): LocalFocusSession | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(focusStorageKey) ?? 'null') as LocalFocusSession | null;
    return value && typeof value.blockId === 'string' && Number.isFinite(Date.parse(value.commitmentStartedAt)) ? value : null;
  } catch { return null; }
}

function readRestUntil(): string | null {
  try {
    const value = window.localStorage.getItem(restStorageKey);
    return value && Number.isFinite(Date.parse(value)) ? value : null;
  } catch { return null; }
}

export function TodayPage() {
  const android = isAndroidApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(() => Boolean(readFocusSession() && !readFocusSession()?.leftAt));
  const [focusSession, setFocusSession] = useState(readFocusSession);
  const focusSessionRef = useRef(focusSession);
  const [returnNudge, setReturnNudge] = useState(() => Boolean(readFocusSession()?.leftAt));
  const [lowEnergyOpen, setLowEnergyOpen] = useState(false);
  const [restUntil, setRestUntil] = useState(readRestUntil);
  const [restInput, setRestInput] = useState(() => format(addMinutes(new Date(), 20), "yyyy-MM-dd'T'HH:mm"));
  const [restDue, setRestDue] = useState(false);
  const [clockNow, setClockNow] = useState(Date.now);
  const [firstActionDraft, setFirstActionDraft] = useState('');
  const notify = useUiStore((state) => state.notify);
  const [celebrationTitle, setCelebrationTitle] = useState('');
  const [selectedDate, setSelectedDate] = useState(() => {
    const focusDate = (location.state as { focusDate?: string } | null)?.focusDate;
    return focusDate && !Number.isNaN(Date.parse(focusDate)) ? new Date(focusDate) : new Date();
  });
  const [actionError, setActionError] = useState('');
  const [activeShift, setActiveShift] = useState<StoredProposal | null>(null);
  const [mobileActionsBlockId, setMobileActionsBlockId] = useState<string | null>(null);
  const [reminderSettingsOpen, setReminderSettingsOpen] = useState(false);
  const [mobileView, setMobileView] = useState<'todo' | 'completed' | 'missed'>('todo');
  const focusDate = (location.state as { focusDate?: string } | null)?.focusDate;
  useEffect(() => {
    if (focusDate && !Number.isNaN(Date.parse(focusDate))) setSelectedDate(new Date(focusDate));
  }, [focusDate]);
  useEffect(() => {
    if (!celebrationTitle) return undefined;
    const timer = window.setTimeout(() => setCelebrationTitle(''), 1800);
    return () => window.clearTimeout(timer);
  }, [celebrationTitle]);
  useEffect(() => {
    function markAway() {
      const current = focusSessionRef.current;
      if (!current || current.leftAt) return;
      const updated = { ...current, leftAt: new Date().toISOString(), interruptions: current.interruptions + 1 };
      focusSessionRef.current = updated;
      window.localStorage.setItem(focusStorageKey, JSON.stringify(updated));
    }
    function handleVisibility() {
      if (document.visibilityState === 'hidden') markAway();
      else {
        const saved = readFocusSession();
        focusSessionRef.current = saved;
        setFocusSession(saved);
        if (saved?.leftAt) setReturnNudge(true);
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', markAway);
    return () => {
      markAway();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', markAway);
    };
  }, []);
  useEffect(() => {
    if (!focusMode) return undefined;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [focusMode]);
  useEffect(() => {
    if (!restUntil) return undefined;
    const check = () => {
      if (Date.now() < new Date(restUntil).getTime()) return;
      window.localStorage.removeItem(restStorageKey);
      setRestUntil(null);
      setRestDue(true);
      notify({ id: 'today-rest-due', title: '约定的休息时间到了', body: '不必补偿进度，先做两分钟就好。' });
    };
    check();
    const timer = window.setInterval(check, 15_000);
    return () => window.clearInterval(timer);
  }, [restUntil, notify]);
  useUiStore((state) => state.refreshNonce);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const bigFish = preferences.personaId === 'whale_girl';
  const queriedBlocks = useLiveQuery(() => db.calendarBlocks.orderBy('startAt').toArray(), []);
  const queriedRecords = useLiveQuery(() => db.executionRecords.toArray(), []);
  const pendingShifts = useLiveQuery(() => db.proposals.where('status').equals('pending').and((item) => item.kind === 'shift_group').toArray(), []) ?? [];
  const blocks = useMemo(() => queriedBlocks ?? [], [queriedBlocks]);
  const records = useMemo(() => queriedRecords ?? [], [queriedRecords]);
  const isViewingToday = isSameDay(selectedDate, new Date());
  const selectedBlocks = useMemo(
    () => blocks.filter((block) => isSameDay(new Date(block.startAt), selectedDate)),
    [blocks, selectedDate],
  );
  const scheduledBlocks = useMemo(() => selectedBlocks.filter((block) => block.status !== 'missed'), [selectedBlocks]);
  const inProgressBlocks = selectedBlocks.filter((block) => block.status === 'in_progress');
  const plannedBlocks = selectedBlocks.filter((block) => block.status === 'planned');
  const doneBlocks = selectedBlocks.filter((block) => block.status === 'completed');
  const nextBlock = scheduledBlocks.find((block) => block.status === 'in_progress')
    ?? scheduledBlocks.find((block) => block.status === 'planned');
  const remainingPlannedBlocks = plannedBlocks.filter((block) => !bigFish || inProgressBlocks.length > 0 || block.id !== nextBlock?.id);
  const focusedBlock = scheduledBlocks.find((block) => block.id === focusSession?.blockId && ['planned', 'in_progress'].includes(block.status)) ?? nextBlock;
  const nextTask = useLiveQuery(() => nextBlock ? db.tasks.get(nextBlock.taskId) : undefined, [nextBlock?.taskId]);
  const focusedTask = useLiveQuery(() => focusedBlock ? db.tasks.get(focusedBlock.taskId) : undefined, [focusedBlock?.taskId]);
  useEffect(() => setFirstActionDraft(nextTask?.firstAction ?? ''), [nextTask?.id, nextTask?.firstAction]);
  const returningToTask = Boolean(nextBlock && focusSession?.blockId === nextBlock.id && focusSession?.leftAt && returnNudge);
  const commitmentRemaining = focusSession && focusedBlock?.id === focusSession.blockId
    ? Math.max(0, focusSession.commitmentMinutes * 60 - Math.floor((clockNow - Date.parse(focusSession.commitmentStartedAt)) / 1000))
    : 0;
  const visibleBlocks = useMemo(
    () => isViewingToday ? scheduledBlocks.filter((block) => block.id !== nextBlock?.id) : scheduledBlocks,
    [scheduledBlocks, isViewingToday, nextBlock?.id],
  );
  const activeBlocks = scheduledBlocks.filter((block) => block.status !== 'cancelled');
  const missedBlocksToDecide = useMemo(
    () => blocks
      .filter((block) => block.status === 'missed' && !blocks.some((candidate) => candidate.rescheduledFromBlockId === block.id))
      .sort((a, b) => a.startAt.localeCompare(b.startAt)),
    [blocks],
  );
  const mobileMissedBlocks = isViewingToday ? missedBlocksToDecide
    : missedBlocksToDecide.filter((block) => isSameDay(new Date(block.startAt), selectedDate));
  const completedBlocks = activeBlocks.filter((block) => block.status === 'completed').length;
  const completionRate = activeBlocks.length ? completedBlocks / activeBlocks.length : 0;
  const heroShifts = isViewingToday && nextBlock ? pendingShifts.filter((proposal) => {
    const moves = (proposal.payload as { moves?: Array<{ block_id: string }> }).moves ?? [];
    return moves.some((move) => move.block_id === nextBlock.id)
      && !moves.some((move) => missedBlocksToDecide.some((block) => block.id === move.block_id));
  }) : [];
  const otherShifts = pendingShifts.filter((proposal) => {
    const payload = proposal.payload as { moves?: Array<{ block_id: string }> };
    return payload.moves?.some((move) => scheduledBlocks.some((block) => block.id === move.block_id))
      && !payload.moves?.some((move) => missedBlocksToDecide.some((block) => block.id === move.block_id))
      && !heroShifts.some((item) => item.id === proposal.id);
  });
  const dayPostponed = records.filter((record) => record.event === 'postponed' && isSameDay(new Date(record.occurredAt), selectedDate)).length;
  const latestStartByBlock = useMemo(() => {
    const result = new Map<string, string>();
    for (const record of records) {
      if (record.event !== 'started' && record.event !== 'resumed') continue;
      const previous = result.get(record.blockId);
      if (!previous || new Date(record.occurredAt).getTime() > new Date(previous).getTime()) {
        result.set(record.blockId, record.occurredAt);
      }
    }
    return result;
  }, [records]);
  const weekDates = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(new Date(), index)), []);
  const mobileActionsBlock = blocks.find((block) => block.id === mobileActionsBlockId);

  async function setMobileBlockReminder(minutes: number | undefined) {
    if (!mobileActionsBlock) return;
    setActionError('');
    try {
      if (preferences.androidRemindersEnabled === false && minutes !== -1) {
        setActionError('系统提醒总开关已关闭。请先到“设置 → 提醒”开启。');
        return;
      }
      if (minutes !== -1) {
        const allowed = await requestNativeReminderPermission();
        if (!allowed) {
          setActionError('请允许 Alice 发送通知，返回后再选择一次。');
          return;
        }
      }
      await updateBlockReminder(mobileActionsBlock.id, minutes);
      const nextBlocks = await db.calendarBlocks.toArray();
      await syncNativeReminders(nextBlocks, preferences.personaId, preferences.reminderMinutesBefore, true);
      setReminderSettingsOpen(false);
      setMobileActionsBlockId(null);
      notify({
        id: `reminder-saved-${mobileActionsBlock.id}`,
        title: minutes === -1 ? '已关闭这项提醒' : '闹钟已设置',
        body: minutes === undefined
          ? `“${mobileActionsBlock.title}”将跟随默认提醒时间。`
          : minutes === 0
            ? `将在“${mobileActionsBlock.title}”开始时提醒你。`
            : minutes === -1
              ? `“${mobileActionsBlock.title}”不再发送提醒。`
              : `将在“${mobileActionsBlock.title}”开始前 ${minutes} 分钟提醒你。`,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '设置闹钟失败，请稍后再试。');
    }
  }

  function reminderLabel(block: typeof blocks[number]): string {
    const reminder = block.reminderOverrideMinutes;
    if (reminder === undefined) return `跟随默认 · 提前 ${preferences.reminderMinutesBefore} 分钟`;
    if (reminder === -1) return '已关闭';
    return reminder === 0 ? '任务开始时' : `提前 ${reminder} 分钟`;
  }

  function mobileCard(block: typeof blocks[number], readOnly = false) {
    return <TaskCard
      key={block.id}
      block={block}
      mobile
      featured={bigFish && block.id === nextBlock?.id && block.status === 'planned'}
      readOnly={readOnly}
      onStart={() => block.status === 'in_progress' ? continueFocus(block.id) : void begin(block.id)}
      onComplete={() => void finish(block.id)}
      onPostpone={() => void prepareShift(block.id)}
      onReschedule={() => void prepareShift(block.id)}
      onMore={() => { setReminderSettingsOpen(false); setActionError(''); setMobileActionsBlockId(block.id); }}
      startedAt={latestStartByBlock.get(block.id)}
    />;
  }

  function selectDate(date: Date) {
    setSelectedDate(date);
    setMobileView('todo');
    setRecoveryOpen(false);
    if (!isSameDay(date, new Date())) setFocusMode(false);
  }

  function handleTaskTabsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = ['todo', 'completed', 'missed'] as const;
    let index = tabs.indexOf(mobileView);
    if (event.key === 'ArrowRight') index = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') index = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabs.length - 1;
    else return;
    event.preventDefault();
    setMobileView(tabs[index]);
    event.currentTarget.querySelector<HTMLButtonElement>(`#today-tab-${tabs[index]}`)?.focus();
  }

  function saveFocusSession(session: LocalFocusSession | null) {
    focusSessionRef.current = session;
    setFocusSession(session);
    if (session) window.localStorage.setItem(focusStorageKey, JSON.stringify(session));
    else window.localStorage.removeItem(focusStorageKey);
  }

  function continueFocus(blockId = nextBlock?.id) {
    if (!blockId) return;
    saveFocusSession({ blockId, commitmentStartedAt: new Date().toISOString(), commitmentMinutes: 2,
      lowEnergy: focusSession?.lowEnergy ?? false, interruptions: focusSession?.interruptions ?? 0 });
    setReturnNudge(false);
    setRestDue(false);
    setFocusMode(true);
  }

  function scheduleRest() {
    const when = new Date(restInput);
    if (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now()) {
      setActionError('请选择晚于现在的具体休息结束时间。');
      return;
    }
    setActionError('');
    setRestUntil(when.toISOString());
    window.localStorage.setItem(restStorageKey, when.toISOString());
    setLowEnergyOpen(false);
    setFocusMode(false);
  }

  async function saveFirstAction() {
    if (!nextTask || firstActionDraft.trim() === (nextTask.firstAction ?? '')) return;
    try { await updateTaskFirstAction(nextTask.id, firstActionDraft); }
    catch (error) { setActionError(error instanceof Error ? error.message : '无法保存这一步。'); }
  }

  async function finish(blockId: string) {
    await completeBlock(blockId);
    if (focusSessionRef.current?.blockId === blockId) saveFocusSession(null);
    setFocusMode(false);
    setCelebrationTitle(blocks.find((block) => block.id === blockId)?.title ?? '这一项');
    if (preferences.encouragementEnabled) {
      notify({
        id: `complete-${blockId}`,
        title: preferences.emojiEnabled ? '完成了一步 ✨' : '完成了一步',
        body: preferences.expressionStyle === 'enthusiastic' ? '做得漂亮，下一步可以稍后再决定。' : '真实完成比完美计划更重要。',
      });
    }
  }

  async function begin(blockId: string, lowEnergy = false, commitmentMinutes = 5) {
    setActionError('');
    try {
      await startBlock(blockId);
      saveFocusSession({ blockId, commitmentStartedAt: new Date().toISOString(), commitmentMinutes,
        lowEnergy, interruptions: 0 });
      setReturnNudge(false);
      setRestDue(false);
      setLowEnergyOpen(false);
      setFocusMode(true);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '暂时无法开始这项任务。');
    }
  }

  async function prepareShift(blockId: string) {
    setActionError('');
    setFocusMode(false);
    try {
      const existing = pendingShifts.find((proposal) =>
        (proposal.payload as { moves?: Array<{ block_id: string }> }).moves?.some((move) => move.block_id === blockId));
      setActiveShift(existing ?? await createShiftGroupProposal(blockId));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法生成顺延草案。');
    }
  }

  async function settleShift(id: string, confirm: boolean) {
    setActionError('');
    try {
      if (confirm) await confirmProposal(id, preferences.timezone);
      else await rejectProposal(id);
      setActiveShift(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法处理顺延草案。');
    }
  }

  async function recover(blockId: string, duration: 10 | 25) {
    setActionError('');
    try {
      await recoverMissedBlock(blockId, duration, preferences.timezone);
      notify({
        id: `recovered-${blockId}`,
        title: '已安排一个小版本',
        body: `原任务保留为错过记录，新的 ${duration} 分钟版本已放到现在。`,
      });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '无法重新安排这项任务。');
    }
  }

  async function removeMissedTask(blockId: string, title: string) {
    if (!window.confirm(`确定删除“${title}”吗？删除后不会再出现在日程和分析中。`)) return;
    await deleteTaskBlock(blockId);
    notify({ id: `deleted-${blockId}`, title: '任务已删除', body: `“${title}”已从本地日程移除。` });
  }

  const nextTaskCard = nextBlock ? <TaskCard
    key={nextBlock.id}
    block={nextBlock}
    onStart={() => void begin(nextBlock.id)}
    onComplete={() => void finish(nextBlock.id)}
    onPostpone={() => void prepareShift(nextBlock.id)}
    startedAt={latestStartByBlock.get(nextBlock.id)}
    startLabel="先做 5 分钟"
  /> : null;

  if (android && focusMode && focusedBlock && (!focusSession || focusedBlock.id === focusSession.blockId)) {
    const startedAt = latestStartByBlock.get(focusedBlock.id) ?? focusSession?.commitmentStartedAt;
    const elapsedSeconds = startedAt ? Math.max(0, Math.floor((clockNow - Date.parse(startedAt)) / 1000)) : 0;
    return <MobileFocusView block={focusedBlock} bigFish={bigFish} elapsedSeconds={elapsedSeconds} firstAction={focusedTask?.firstAction}
      error={actionError} onClose={() => setFocusMode(false)} onComplete={() => void finish(focusedBlock.id)} onStart={() => void begin(focusedBlock.id)} />;
  }

  if (focusMode && focusedBlock && (!focusSession || focusedBlock.id === focusSession.blockId)) return (
    <div className="today-focus-screen">
      <header className="today-focus-header">
        <div><span className="eyebrow">应用内专注</span><h1>{android ? '专注' : '此刻，只做这一件事。'}</h1></div>
        <button className="button secondary small" type="button" onClick={() => setFocusMode(false)}><X size={16} /> 退出专注</button>
      </header>
      <section className="today-focus-stage" aria-label="当前专注任务">
        {bigFish && <img className="big-fish-desktop-focus-art" src={bigFishImages.working} alt="" />}
        <span className="today-focus-glow" aria-hidden="true"><Focus size={28} /></span>
        {!android && <p>{focusSession?.lowEnergy ? '今天只做低精力版本，做一点就够了。' : '先把注意力留给眼前这一步。'}</p>}
        {focusedTask?.firstAction && <p className="today-focus-first-action">第一步：{focusedTask.firstAction}</p>}
        {focusSession?.blockId === focusedBlock.id && !focusSession.leftAt && <div className="today-commitment" role="status">
          {commitmentRemaining > 0 ? `先做 ${focusSession.commitmentMinutes} 分钟 · 还剩 ${String(Math.floor(commitmentRemaining / 60)).padStart(2, '0')}:${String(commitmentRemaining % 60).padStart(2, '0')}` : '小承诺达成。想继续就继续，不会自动把任务标为完成。'}
        </div>}
        <div className="today-next-card"><TaskCard block={focusedBlock}
          onStart={() => void begin(focusedBlock.id)} onComplete={() => void finish(focusedBlock.id)}
          onPostpone={() => void prepareShift(focusedBlock.id)} startedAt={latestStartByBlock.get(focusedBlock.id)}
          startLabel="开始专注" /></div>
        {!android && <small>此模式只收起 Alice 页面内容，不会限制手机上的其他应用。</small>}
       </section>
    </div>
  );

  const hour = new Date().getHours();
  const companionMood: BigFishMood = celebrationTitle ? 'happy' : !isViewingToday || mobileView === 'missed' ? 'planning'
    : mobileView === 'completed' && doneBlocks.length ? 'happy' : nextBlock?.status === 'in_progress' ? 'working'
      : !nextBlock && (hour >= 22 || hour < 6) ? 'sleep'
        : !nextBlock && ((hour >= 11 && hour < 14) || (hour >= 17 && hour < 20)) ? 'meal' : 'hello';
  const companionCopy = celebrationTitle ? '这一步拿下！……尾巴自己晃的。' : mobileView === 'missed' ? '这项还要不要？本鱼听你安排。'
    : !isViewingToday ? '本鱼先把这天的安排摊开。' : ({ hello: '鱼粮先放一边，今天先办这件。', working: '本鱼安静坐好，你忙你的。',
      happy: '做过的每一步，都有凭有据。', sleep: '鱼尾收好，今晚慢慢收工。', meal: '饭要趁热，任务回来再说。', planning: '本鱼理时间，你来拍板。', start: '闹钟响啦，摸鱼搭子该出场了。' }[companionMood]);

  return (
    <div className="page-stack today-page">
      <header className="page-header today-page-header">
        <div>
          {android ? <><h1 aria-label={isViewingToday ? '今天' : format(selectedDate, 'M月d日', { locale: zhCN })}><label className="today-mobile-date"><span>{isViewingToday ? '今天' : format(selectedDate, 'M月d日', { locale: zhCN })}</span><ChevronDown size={19} /><input aria-label="切换日期" type="date" value={format(selectedDate, 'yyyy-MM-dd')} onChange={(event) => { if (event.target.value) selectDate(new Date(`${event.target.value}T12:00:00`)); }} /></label></h1><span className="eyebrow">{format(selectedDate, 'M月d日 EEEE', { locale: zhCN })}</span></> : <><span className="eyebrow">{format(selectedDate, 'M月d日 EEEE', { locale: zhCN })}</span><h1>{isViewingToday ? '今天，先做好一件事。' : '提前看一眼，让计划有着落。'}</h1></>}
          {!android && !isViewingToday && <p>这是已保存的未来计划；你可以预览、调整，并在到来时执行。</p>}
        </div>
        {android ? <div className="today-mobile-header-actions">
          {!isViewingToday && <button className="today-return-button" type="button" onClick={() => selectDate(new Date())}>回到今天</button>}
          <button className="mobile-round-button today-add-button" aria-label="添加安排" title="添加安排" type="button" onClick={() => navigate('/alice', { state: { mode: 'manual' } })}><Plus size={23} /></button>
        </div> : !isViewingToday && <button className="button secondary" onClick={() => navigate('/alice')} type="button">和 Alice 规划 <ArrowRight size={17} /></button>}
      </header>

      {android && <section className="today-mobile-dashboard" aria-label={isViewingToday ? '今天的任务' : `${format(selectedDate, 'M月d日', { locale: zhCN })}的任务`}>
        {actionError && <p className="inline-error" role="alert">{actionError}</p>}
        <div className="today-task-tabs" role="tablist" aria-label="任务分类" onKeyDown={handleTaskTabsKeyDown}>
          {([{ id: 'todo', label: '待办', count: inProgressBlocks.length + plannedBlocks.length }, { id: 'completed', label: '已完成', count: doneBlocks.length }, { id: 'missed', label: '待决定', count: mobileMissedBlocks.length }] as const).map((tab) => <button key={tab.id} id={`today-tab-${tab.id}`} role="tab" tabIndex={mobileView === tab.id ? 0 : -1} aria-selected={mobileView === tab.id} aria-controls="today-task-panel" type="button" onClick={() => setMobileView(tab.id)}>{tab.label}<span>{tab.count}</span></button>)}
        </div>
        <div className="today-task-panel" id="today-task-panel" role="tabpanel" aria-labelledby={`today-tab-${mobileView}`}>
          {bigFish && <BigFishCompanion mood={companionMood}>{companionCopy}</BigFishCompanion>}
          {mobileView === 'todo' && <>
            {inProgressBlocks.length > 0 && <section className="today-mobile-group" aria-label="进行中"><h2>进行中</h2>{inProgressBlocks.map((block) => mobileCard(block))}</section>}
            {bigFish && !inProgressBlocks.length && nextBlock?.status === 'planned' && <section className="today-mobile-group" aria-label="下一项任务">{mobileCard(nextBlock)}</section>}
            {remainingPlannedBlocks.length > 0 && <section className="today-mobile-group" aria-label="待办"><h2>接下来 <small>{remainingPlannedBlocks.length}</small></h2>{remainingPlannedBlocks.map((block) => mobileCard(block))}</section>}
            {!inProgressBlocks.length && !plannedBlocks.length && <div className="today-mobile-empty"><Check size={28} /><span>{doneBlocks.length ? '待办已完成' : isViewingToday ? '今天没有安排' : '这一天没有安排'}</span><button className="button secondary small" type="button" onClick={() => navigate('/alice', { state: { mode: 'manual' } })}>去安排</button></div>}
          </>}
          {mobileView === 'completed' && <section className="today-mobile-group today-mobile-completed" aria-label="已完成">{doneBlocks.map((block) => mobileCard(block, true))}{!doneBlocks.length && <div className="today-mobile-empty"><Check size={28} /><span>还没有完成记录</span></div>}</section>}
          {mobileView === 'missed' && <section className="today-mobile-group today-mobile-missed-group" aria-label="待决定">{mobileMissedBlocks.map((block) => mobileCard(block))}{!mobileMissedBlocks.length && <div className="today-mobile-empty"><Check size={28} /><span>没有待决定的任务</span></div>}</section>}
        </div>
      </section>}
      {bigFish && !android && <BigFishCompanion mood={companionMood}>{companionCopy}</BigFishCompanion>}

      {!android && isViewingToday && <section className="today-next-step" aria-label="下一步">
        <div className="today-next-heading">
          <div><span className="eyebrow">下一步</span>{!android && preferences.dailyBriefEnabled && <p>{nextBlock ? (nextBlock.status === 'in_progress' ? '已经开始，继续保持。' : '只看这一项，开始就好。') : '暂时没有待开始的安排。'}</p>}</div>
          {nextBlock && <button className="button secondary small" type="button" onClick={() => setFocusMode(true)}><Focus size={16} /> 进入专注</button>}
        </div>
        <div className="today-next-card">
          {nextTaskCard ?? (android ? <div className="today-empty-next">今天暂无安排</div> : <button className="empty-state actionable" type="button" onClick={() => navigate('/alice', { state: { autoPrompt: '请为我推荐一个25分钟、现在就能开始的小任务。' } })}>
            <div className="empty-symbol">○</div><h3>{android ? '暂无下一项' : '先留一点空间给自己'}</h3>{!android && <p>快速添加一个小任务，或让 Alice 帮你找到下一步。</p>}
          </button>)}
          {heroShifts.map((proposal) => <button className="shift-draft-link" key={proposal.id} type="button" onClick={() => setActiveShift(proposal)}>查看待确认的时间调整 <ArrowRight size={16} /></button>)}
        </div>
        {nextTask && (android ? <details className="today-first-action mobile-first-action">
          <summary>{firstActionDraft.trim() ? `第一步：${firstActionDraft}` : '设置第一步'}</summary>
          <input aria-label="开始时只做什么" maxLength={120} value={firstActionDraft} placeholder="例如：打开文档" onChange={(event) => setFirstActionDraft(event.target.value)} onBlur={() => void saveFirstAction()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        </details> : <label className="today-first-action">开始时只做什么？
          <input aria-label="开始时只做什么" maxLength={120} value={firstActionDraft} placeholder="例如：打开文档，写出第一句话" onChange={(event) => setFirstActionDraft(event.target.value)} onBlur={() => void saveFirstAction()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
        </label>)}
        {returningToTask && <div className="today-return-nudge" role="status">
          <span>刚才离开了一会儿，不用从头来。{focusSession && `已返回 ${focusSession.interruptions} 次。`}</span>
          <button className="button primary small" type="button" onClick={() => continueFocus()}>继续 2 分钟</button>
          <button className="button ghost small" type="button" onClick={() => setReturnNudge(false)}>稍后再说</button>
        </div>}
        {restDue && nextBlock && <div className="today-return-nudge" role="status"><span>休息时间到了，现在只需迈出一小步。</span><button className="button primary small" type="button" onClick={() => nextBlock.status === 'planned' ? void begin(nextBlock.id, true, 2) : continueFocus()}>先做 2 分钟</button></div>}
        {nextBlock && !restUntil && <div className="today-start-options">
          <button className="button ghost small" type="button" aria-expanded={lowEnergyOpen} onClick={() => setLowEnergyOpen(!lowEnergyOpen)}>今天状态不好？</button>
          {lowEnergyOpen && <div className="today-low-energy">
            {!android && <p>不用决定整天。可以先做低强度版本，也可以休息到一个明确时间；原日程不会自动改动。</p>}
            <button className="button secondary small" type="button" onClick={() => nextBlock.status === 'planned' ? void begin(nextBlock.id, true) : continueFocus()}>低精力版，先做 5 分钟</button>
            <label>休息到 <input aria-label="休息结束时间" type="datetime-local" value={restInput} onChange={(event) => setRestInput(event.target.value)} /></label>
            <button className="button secondary small" type="button" onClick={scheduleRest}>到时提醒我</button>
            {!android && <small>提醒仅在 Alice 打开时显示；关闭应用后，重新打开会补报。</small>}
          </div>}
        </div>}
        {restUntil && <div className="today-rest-note" role="status">已决定休息到 {format(new Date(restUntil), 'M月d日 HH:mm')}。<button className="button ghost small" type="button" onClick={() => { setRestUntil(null); window.localStorage.removeItem(restStorageKey); }}>取消休息</button></div>}
        {actionError && <p className="inline-error" role="alert">{actionError}</p>}
        {activeBlocks.length > 0 && <div className="today-next-progress" aria-label={`今日已完成 ${completedBlocks} 项，共 ${activeBlocks.length} 项`}>
          <span>{completedBlocks}/{activeBlocks.length} 已完成</span>
          <div className="today-progress-track"><span style={{ width: `${completionRate * 100}%` }} /></div>
          {dayPostponed > 0 && <span>已经推迟 {dayPostponed} 次</span>}
        </div>}
        {celebrationTitle && <div className="today-celebration" role="status"><Sparkles size={21} /><strong>“{celebrationTitle}”完成了。</strong><span>这一小步，值得记住。</span></div>}
      </section>}

      {!android && <section className="date-navigator" aria-label="计划日期">
        <button className="date-nav-button" type="button" aria-label="前一天" title="前一天" onClick={() => selectDate(addDays(selectedDate, -1))}><ArrowLeft size={18} /></button>
        <div className="date-strip" aria-label="未来七天">
          {weekDates.map((date) => (
            <button
              key={date.toISOString()}
              className={isSameDay(date, selectedDate) ? 'date-choice selected' : 'date-choice'}
              onClick={() => selectDate(date)}
              type="button"
            >
              <span>{isSameDay(date, new Date()) ? '今天' : format(date, 'EEEEE', { locale: zhCN })}</span>
              <strong>{format(date, 'd')}</strong>
            </button>
          ))}
        </div>
        <label className="date-picker"><CalendarDays size={16} /><span className="sr-only">查看日期</span><input aria-label="查看日期" type="date" value={format(selectedDate, 'yyyy-MM-dd')} onChange={(event) => { if (event.target.value) selectDate(new Date(`${event.target.value}T12:00:00`)); }} /></label>
        {!isViewingToday && <button className="button ghost small" type="button" onClick={() => selectDate(new Date())}>回到今天</button>}
        <button className="date-nav-button" type="button" aria-label="后一天" title="后一天" onClick={() => selectDate(addDays(selectedDate, 1))}><ArrowRight size={18} /></button>
      </section>}

      {!android && isViewingToday && missedBlocksToDecide.length > 0 && (
        <section className="recovery-section" aria-label="需要重新决定">
          <div className="section-heading">
            <div>{!android && <span className="eyebrow">任务清理</span>}<h2>需要重新决定</h2></div>
            {android ? <button className="recovery-toggle" type="button" aria-expanded={recoveryOpen} onClick={() => setRecoveryOpen(!recoveryOpen)}>{missedBlocksToDecide.length} 项 <ArrowRight size={16} /></button> : <span className="count-badge">{missedBlocksToDecide.length}</span>}
          </div>
          {!android && <p className="muted">这些任务已错过预定时间。先决定它们还是否重要，不要让旧计划一直堆着。</p>}
          {actionError && <p className="inline-error" role="alert">{actionError}</p>}
          {(!android || recoveryOpen) && <div className="recovery-list">
            {missedBlocksToDecide.map((block) => <article className="recovery-card" key={block.id}>
              <div><strong>{block.title}</strong><p>已错过约 {missedAgeMinutes(block)} 分钟</p></div>
              <div className="recovery-actions">
                <button className="button secondary small" type="button" onClick={() => void recover(block.id, 10)}>先做 10 分钟</button>
                <button className="button secondary small" type="button" onClick={() => void prepareShift(block.id)}>今天找时间</button>
                <button className="recovery-delete" aria-label={`删除任务：${block.title}`} title="删除任务" type="button" onClick={() => void removeMissedTask(block.id, block.title)}><Trash2 size={17} /></button>
              </div>
              {pendingShifts.filter((proposal) => (proposal.payload as { moves?: Array<{ block_id: string }> }).moves?.some((move) => move.block_id === block.id)).map((proposal) => <button className="shift-draft-link" key={proposal.id} type="button" onClick={() => setActiveShift(proposal)}>查看待确认的时间调整 <ArrowRight size={16} /></button>)}
            </article>)}
          </div>}
        </section>
      )}

      {!android && !isViewingToday && <section className="today-overview">
          <div className="progress-orb" style={{ '--progress': `${completionRate * 360}deg` } as CSSProperties}>
            <div>
            <strong>{Math.round(completionRate * 100)}%</strong>
            <span>{isViewingToday ? '今日完成' : '当天完成'}</span>
          </div>
        </div>
        <div>
          <span className="eyebrow">{isViewingToday ? '今日节奏' : '计划预览'}</span>
          <h2>{scheduledBlocks.length ? `${scheduledBlocks.length} 个时间块，保持轻盈。` : `${isViewingToday ? '今天' : '这一天'}还没有安排。`}</h2>
          <p>{dayPostponed ? `已经推迟 ${dayPostponed} 次，可以考虑把下一步再缩小。` : isViewingToday ? '完成后再决定下一件事。' : '提前看见安排，到了当天再专注执行。'}</p>
        </div>
      </section>}

      {!android && (isViewingToday ? <button className="mobile-add-trigger plan-entry" type="button" onClick={() => navigate('/alice', { state: { mode: 'manual' } })}><Plus size={19} /> 添加安排 <ArrowRight size={17} /></button> : <div className="future-plan-note"><CalendarDays size={19} /><span>正在查看 {format(selectedDate, 'M月d日', { locale: zhCN })} 的计划。新增与调整请前往 Alice。</span><button className="button secondary small" onClick={() => navigate('/alice', { state: { mode: 'manual' } })} type="button">添加安排</button></div>)}

      {!android && (!isViewingToday || visibleBlocks.length > 0 || otherShifts.length > 0) && <section className="section-block today-later-section">
        {actionError && !isViewingToday && <p className="inline-error" role="alert">{actionError}</p>}
        <div className="section-heading">
          <div>
            {!android && <span className="eyebrow">时间线</span>}
            <h2>{isViewingToday ? '其他安排' : android ? '日程' : `${format(selectedDate, 'M月d日', { locale: zhCN })} 的安排`}</h2>
          </div>
          <div className="section-tools">
            <span className="count-badge">{visibleBlocks.length}</span>
          </div>
        </div>
        <div className="task-list">
          {visibleBlocks.length ? (
            visibleBlocks.map((block) => (
              <TaskCard
                key={block.id}
                block={block}
                onStart={() => void begin(block.id)}
                onComplete={() => void finish(block.id)}
                onPostpone={() => void prepareShift(block.id)}
                onReschedule={() => void prepareShift(block.id)}
                startedAt={latestStartByBlock.get(block.id)}
              />
            ))
          ) : !isViewingToday ? (
            <button className="empty-state actionable" type="button" onClick={() => navigate('/alice', { state: { autoPrompt: '请为我推荐一个25分钟、现在就能开始的小任务。' } })}>
              <div className="empty-symbol">○</div>
              <h3>{android ? '暂无安排' : isViewingToday ? '留白也是计划的一部分' : '这一天还留有空间'}</h3>
              {!android && <p>{isViewingToday ? '快速加入一个25分钟任务，或让 Alice 帮你找到合适时间。' : '可以提前和 Alice 规划，或保持这份留白。'}</p>}
            </button>
          ) : null}
          {otherShifts.map((proposal) => <button className="shift-draft-link" key={proposal.id} type="button" onClick={() => setActiveShift(proposal)}>查看待确认的时间调整 <ArrowRight size={16} /></button>)}
        </div>
      </section>}
      {android && mobileActionsBlock && <AppDialog title={mobileActionsBlock.title} className="today-mobile-actions-dialog" onClose={() => { setMobileActionsBlockId(null); setReminderSettingsOpen(false); }}>
        <p className="muted">{format(new Date(mobileActionsBlock.startAt), 'M月d日 HH:mm')}–{format(new Date(mobileActionsBlock.endAt), 'HH:mm')}</p>
        <div className="today-mobile-action-list">
          {mobileActionsBlock.status === 'planned' && <button className="button secondary" type="button" onClick={() => { setMobileActionsBlockId(null); void begin(mobileActionsBlock.id); }}><Play size={16} fill="currentColor" /> 开始专注</button>}
          {mobileActionsBlock.status === 'in_progress' && <button className="button secondary" type="button" onClick={() => { setMobileActionsBlockId(null); continueFocus(mobileActionsBlock.id); }}><Play size={16} fill="currentColor" /> 继续专注</button>}
          {mobileActionsBlock.status !== 'completed' && <button className="button secondary" type="button" onClick={() => { setMobileActionsBlockId(null); void finish(mobileActionsBlock.id); }}><Check size={16} /> 标记完成</button>}
          {mobileActionsBlock.status === 'planned' && <button className="button secondary" type="button" onClick={() => { setMobileActionsBlockId(null); void prepareShift(mobileActionsBlock.id); }}><ArrowRight size={16} /> 推迟 10 分钟</button>}
          {mobileActionsBlock.status === 'planned' && <button className="button secondary" type="button" onClick={() => setReminderSettingsOpen((open) => !open)}><AlarmClock size={16} /> {reminderSettingsOpen ? '收起闹钟设置' : `设置闹钟 · ${reminderLabel(mobileActionsBlock)}`}</button>}
          {mobileActionsBlock.status === 'missed' && <button className="button secondary" type="button" onClick={() => { setMobileActionsBlockId(null); void prepareShift(mobileActionsBlock.id); }}><ArrowRight size={16} /> 今天找时间</button>}
          {mobileActionsBlock.status === 'missed' && <button className="recovery-delete" aria-label={`删除任务：${mobileActionsBlock.title}`} title="删除任务" type="button" onClick={() => { setMobileActionsBlockId(null); void removeMissedTask(mobileActionsBlock.id, mobileActionsBlock.title); }}><Trash2 size={18} /></button>}
        </div>
        {reminderSettingsOpen && mobileActionsBlock.status === 'planned' && <section className="task-reminder-options" aria-label="提醒时间">
          <strong>提醒时间</strong>
          <div>
            {[
              { value: undefined, label: `默认 ${preferences.reminderMinutesBefore} 分钟` },
              { value: 0, label: '准时' },
              { value: 5, label: '提前 5 分钟' },
              { value: 10, label: '提前 10 分钟' },
              { value: 20, label: '提前 20 分钟' },
              { value: 30, label: '提前 30 分钟' },
              { value: -1, label: '关闭提醒' },
            ].map((option) => <button
              key={String(option.value ?? 'default')}
              className={(mobileActionsBlock.reminderOverrideMinutes === option.value
                || (option.value === undefined && mobileActionsBlock.reminderOverrideMinutes === undefined)) ? 'button primary small' : 'button secondary small'}
              type="button"
              aria-pressed={mobileActionsBlock.reminderOverrideMinutes === option.value}
              onClick={() => void setMobileBlockReminder(option.value)}
            >{option.label}</button>)}
          </div>
          {actionError && <p className="inline-error" role="alert">{actionError}</p>}
        </section>}
      </AppDialog>}
      {activeShift && <AppDialog title="调整时间草案" className="shift-dialog" onClose={() => { setActiveShift(null); setActionError(''); }}>
        <ProposalCard
          proposal={activeShift}
          onConfirm={() => settleShift(activeShift.id, true)}
          onReject={() => settleShift(activeShift.id, false)}
          error={actionError}
        />
      </AppDialog>}
    </div>
  );
}
