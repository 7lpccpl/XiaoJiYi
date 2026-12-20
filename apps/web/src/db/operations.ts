import type { components } from '@alice/contracts';
import { addMinutes, differenceInMinutes } from 'date-fns';

import type {
  AliceBackup,
  AdjustSchedulePayload,
  BreakdownProposalPayload,
  CalendarBlock,
  ConversationMessage,
  ExecutionEvent,
  ExecutionRecord,
  Note,
  StoredProposal,
  Task,
  RecurrenceRule,
  RecurrencePlan,
  RecurrenceProposalPayload,
  ScheduleMove,
  ShiftGroupPayload,
  UserPreferences,
} from '../domain/types';
import { addCalendarDays, dateInTimezone, expandRecurrencePlan, validateRecurrenceProposal } from '../domain/recurrence';
import { broadcastDataChange } from '../services/broadcast';
import { AliceDatabase, db, defaultPreferences } from './database';

type ApiProposal =
  | components['schemas']['CreateScheduleProposal']
  | components['schemas']['RescheduleProposal']
  | components['schemas']['CancelProposal']
  | components['schemas']['BreakdownProposal']
  | components['schemas']['AdjustScheduleProposal']
  | components['schemas']['ShiftGroupProposal']
  | components['schemas']['RecurrenceProposal'];

export class ProposalStateError extends Error {}
export class ScheduleConflictError extends Error {}

export interface ConfirmProposalResult {
  kind: StoredProposal['kind'];
  createdTaskCount: number;
}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

export async function addMessage(
  role: ConversationMessage['role'],
  content: string,
  provider?: string,
  database: AliceDatabase = db,
): Promise<ConversationMessage> {
  const message = await database.transaction('rw', database.messages, async () => {
    const last = await database.messages.orderBy('createdAt').last();
    const now = Date.now();
    const previous = last ? Date.parse(last.createdAt) : 0;
    // Preserve send/reply order even when the clock has millisecond ties.
    const timestamp = previous >= now && previous < now + 1000 ? previous + 1 : now;
    const row: ConversationMessage = { id: newId(), role, content, createdAt: new Date(timestamp).toISOString(), provider };
    await database.messages.add(row);
    return row;
  });
  broadcastDataChange();
  return message;
}

export async function addAnalysisMessage(
  role: ConversationMessage['role'],
  content: string,
  provider?: string,
  analysisSummary?: ConversationMessage['analysisSummary'],
  database: AliceDatabase = db,
): Promise<ConversationMessage> {
  const message: ConversationMessage = {
    id: newId(), role, content, createdAt: nowIso(), provider,
    channel: 'analysis', analysisSummary,
  };
  await database.messages.add(message);
  broadcastDataChange();
  return message;
}

export async function createNote(database: AliceDatabase = db): Promise<Note> {
  const timestamp = nowIso();
  const note: Note = { id: newId(), title: '', content: '', createdAt: timestamp, updatedAt: timestamp };
  await database.notes.add(note);
  broadcastDataChange();
  return note;
}

export async function saveDiary(
  content: string, day: string, authorPersona: Note['authorPersona'], database: AliceDatabase = db,
): Promise<Note> {
  if (!content.trim() || content.length > 8000) throw new Error('日记为空或过长，未保存，请重试。');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !authorPersona) throw new Error('日记日期或作者无效。');
  const timestamp = nowIso();
  const match = /^今日主题[：:]([^\n]+)\n([\s\S]+)$/.exec(content.trim());
  const body = (match?.[2] ?? content).trim();
  const fallback = /健身|运动|跑步/.test(body) ? '身体记得今天的节奏' : /学习|阅读|读书/.test(body) ? '翻过今天这一页' : /累|困|休息/.test(body) ? '今晚慢一点' : '今天的小小瞬间';
  const title = Array.from(match?.[1]?.trim() || fallback).slice(0, 14).join('');
  const note: Note = { id: newId(), title, content: body, authorPersona,
    diaryDate: day, createdAt: timestamp, updatedAt: timestamp };
  await database.notes.add(note);
  broadcastDataChange();
  return note;
}

export async function updateNote(
  noteId: string,
  changes: Partial<Pick<Note, 'title' | 'content' | 'images'>>,
  database: AliceDatabase = db,
): Promise<void> {
  await database.notes.update(noteId, { ...changes, updatedAt: nowIso() });
  broadcastDataChange();
}

export async function storeProposals(
  messageId: string,
  proposals: ApiProposal[],
  database: AliceDatabase = db,
  planningId?: string,
): Promise<StoredProposal[]> {
  const createdAt = new Date();
  const rows = proposals.map<StoredProposal>((proposal) => ({
    id: newId(),
    messageId,
    planningId,
    kind: proposal.kind,
    payload: proposal as unknown as Record<string, unknown>,
    status: 'pending',
    createdAt: createdAt.toISOString(),
    expiresAt: addMinutes(createdAt, 24 * 60).toISOString(),
  }));
  await database.transaction('rw', database.proposals, async () => {
    if (planningId && rows.length) {
      const previous = await database.proposals.where('planningId').equals(planningId).and((item) => item.status === 'pending').toArray();
      for (const item of previous) {
        await database.proposals.update(item.id, { status: 'superseded', resolvedAt: createdAt.toISOString() });
      }
    }
    await database.proposals.bulkAdd(rows);
  });
  broadcastDataChange();
  return rows;
}

async function materializePlan(
  plan: RecurrencePlan,
  database: AliceDatabase,
  now: Date,
  strict: boolean,
): Promise<number> {
  const today = dateInTimezone(now, plan.timezone);
  const payload: RecurrenceProposalPayload = {
    kind: 'recurrence', title: plan.title, periods: plan.periods, rationale: '已确认的重复规则。',
  };
  const occurrences = expandRecurrencePlan(payload, plan.timezone, plan.id, today, addCalendarDays(today, 30));
  const existing = await database.calendarBlocks.toArray();
  const keys = new Set(existing.map((block) => block.occurrenceKey).filter(Boolean));
  const excluded = new Set(plan.excludedKeys);
  let created = 0;
  const timestamp = nowIso();
  for (const occurrence of occurrences) {
    if (keys.has(occurrence.key) || excluded.has(occurrence.key) || Date.parse(occurrence.startAt) <= now.getTime()) continue;
    const conflict = existing.find((block) => (
      (block.status === 'planned' || block.status === 'in_progress') &&
      occurrence.startAt < block.endAt && occurrence.endAt > block.startAt
    ));
    if (conflict) {
      if (strict) throw new ScheduleConflictError(`“${occurrence.title}”与“${conflict.title}”冲突，请修改周期草案的时间。`);
      continue;
    }
    const taskId = newId();
    await database.tasks.add({
      id: taskId, seriesId: plan.id, title: occurrence.title,
      notes: `属于：${plan.title} · ${occurrence.periodName}`,
      status: 'planned', priority: 'medium', estimatedMinutes: occurrence.durationMinutes,
      createdAt: timestamp, updatedAt: timestamp,
    });
    const block: CalendarBlock = {
      id: newId(), taskId, seriesId: plan.id, occurrenceKey: occurrence.key,
      title: occurrence.title, startAt: occurrence.startAt, endAt: occurrence.endAt,
      timezone: plan.timezone, status: 'planned', reminderMinutesBefore: 10,
      createdAt: timestamp, updatedAt: timestamp,
    };
    await database.calendarBlocks.add(block);
    existing.push(block);
    keys.add(occurrence.key);
    created += 1;
  }
  return created;
}

export async function ensureRecurrenceOccurrences(database: AliceDatabase = db, now = new Date()): Promise<number> {
  let total = 0;
  await database.transaction('rw', [database.recurrencePlans, database.tasks, database.calendarBlocks], async () => {
    for (const plan of await database.recurrencePlans.toArray()) {
      total += await materializePlan(plan, database, now, false);
    }
  });
  if (total) broadcastDataChange();
  return total;
}

export async function updateRecurrenceProposal(
  proposalId: string,
  payload: RecurrenceProposalPayload,
  database: AliceDatabase = db,
): Promise<void> {
  validateRecurrenceProposal(payload);
  const proposal = await database.proposals.get(proposalId);
  if (!proposal || proposal.status !== 'pending' || proposal.kind !== 'recurrence') {
    throw new ProposalStateError('周期草案已经处理或不存在。');
  }
  if (Date.parse(proposal.expiresAt) <= Date.now()) throw new ProposalStateError('周期草案已过期，请重新生成。');
  await database.proposals.update(proposalId, { payload: payload as unknown as Record<string, unknown> });
  broadcastDataChange();
}

export async function confirmProposal(
  proposalId: string,
  timezone: string,
  database: AliceDatabase = db,
  breakdownMode: 'all' | 'first' = 'all',
): Promise<ConfirmProposalResult> {
  let result: ConfirmProposalResult = { kind: 'create_schedule', createdTaskCount: 0 };
  await database.transaction(
    'rw',
    [database.proposals, database.tasks, database.calendarBlocks, database.executionRecords, database.recurrencePlans],
    async () => {
      const proposal = await database.proposals.get(proposalId);
      if (!proposal || proposal.status !== 'pending') {
        throw new ProposalStateError('这个草案已经处理或不存在。');
      }
      if (new Date(proposal.expiresAt).getTime() <= Date.now()) {
        await database.proposals.update(proposal.id, { status: 'expired', resolvedAt: nowIso() });
        throw new ProposalStateError('这个草案已经过期，请重新生成。');
      }

      if (proposal.kind === 'adjust_schedule' || proposal.kind === 'shift_group') {
        const payload = proposal.payload as unknown as AdjustSchedulePayload | ShiftGroupPayload;
        const moves = payload.moves;
        const newBlock = proposal.kind === 'adjust_schedule' ? payload as AdjustSchedulePayload : undefined;
        await validateJointMoves(moves, database, newBlock);
        const timestamp = nowIso();
        for (const move of moves) {
          const before = await database.calendarBlocks.get(move.block_id);
          if (!before) throw new ProposalStateError('原日程不存在，请重新生成草案。');
          await database.calendarBlocks.update(move.block_id, {
            startAt: move.start_at, endAt: move.end_at, status: 'planned', updatedAt: timestamp,
          });
          await appendExecution(before, 'postponed', {
            minutes: Math.round((new Date(move.start_at).getTime() - new Date(before.startAt).getTime()) / 60000),
          }, database);
        }
        if (newBlock) {
          const taskId = newId();
          await database.tasks.add({
            id: taskId, title: newBlock.title, notes: '', status: 'planned', priority: newBlock.priority,
            estimatedMinutes: newBlock.estimated_minutes, createdAt: timestamp, updatedAt: timestamp,
          });
          await database.calendarBlocks.add({
            id: newId(), taskId, title: newBlock.title, startAt: newBlock.start_at,
            endAt: newBlock.end_at, timezone, status: 'planned', reminderMinutesBefore: 10,
            createdAt: timestamp, updatedAt: timestamp,
          });
        }
        result = { kind: proposal.kind, createdTaskCount: newBlock ? 1 : 0 };
      } else if (proposal.kind === 'recurrence') {
        const payload = proposal.payload as unknown as RecurrenceProposalPayload;
        validateRecurrenceProposal(payload);
        const today = dateInTimezone(new Date(), timezone);
        if (payload.periods.every((period) => period.end_date && period.end_date < today)) {
          throw new ProposalStateError('所有日期段都已结束，请调整周期计划的日期。');
        }
        const timestamp = nowIso();
        const plan: RecurrencePlan = {
          id: newId(), title: payload.title.trim(), timezone, periods: payload.periods,
          excludedKeys: [], createdAt: timestamp, updatedAt: timestamp,
        };
        const created = await materializePlan(plan, database, new Date(), true);
        await database.recurrencePlans.add(plan);
        result = { kind: 'recurrence', createdTaskCount: created };
      } else if (proposal.kind === 'create_schedule') {
        const payload = proposal.payload as unknown as components['schemas']['CreateScheduleProposal'];
        await assertNoConflict(payload.start_at, payload.end_at, undefined, database);
        const timestamp = nowIso();
        const taskId = newId();
        const task: Task = {
          id: taskId,
          title: payload.title,
          notes: '',
          status: 'planned',
          priority: payload.priority,
          estimatedMinutes: payload.estimated_minutes,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        const block: CalendarBlock = {
          id: newId(),
          taskId,
          title: payload.title,
          startAt: payload.start_at,
          endAt: payload.end_at,
          timezone,
          status: 'planned',
          reminderMinutesBefore: 10,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await database.tasks.add(task);
        await database.calendarBlocks.add(block);
        result = { kind: proposal.kind, createdTaskCount: 1 };
      } else if (proposal.kind === 'breakdown') {
        const payload = validateBreakdownPayload(proposal.payload);
        const steps = breakdownMode === 'first' ? payload.steps.slice(0, 1) : payload.steps;
        const timestamp = nowIso();
        const parentTaskId = newId();
        let cursor = new Date(payload.start_at);
        const ranges = steps.map((step) => {
          const startAt = cursor.toISOString();
          cursor = addMinutes(cursor, step.estimated_minutes);
          return { step, startAt, endAt: cursor.toISOString() };
        });
        for (const range of ranges) {
          await assertNoConflict(range.startAt, range.endAt, undefined, database);
        }
        await database.tasks.add({
          id: parentTaskId,
          title: payload.title,
          notes: breakdownMode === 'first' ? 'Alice 拆分草案：仅安排第一步' : 'Alice 拆分草案',
          status: 'planned',
          priority: payload.priority,
          estimatedMinutes: steps.reduce((sum, step) => sum + step.estimated_minutes, 0),
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        for (const range of ranges) {
          const taskId = newId();
          await database.tasks.add({
            id: taskId,
            parentTaskId,
            title: range.step.title,
            notes: `属于：${payload.title}`,
            status: 'planned',
            priority: payload.priority,
            estimatedMinutes: range.step.estimated_minutes,
            createdAt: timestamp,
            updatedAt: timestamp,
          });
          await database.calendarBlocks.add({
            id: newId(),
            taskId,
            title: range.step.title,
            startAt: range.startAt,
            endAt: range.endAt,
            timezone,
            status: 'planned',
            reminderMinutesBefore: 10,
            createdAt: timestamp,
            updatedAt: timestamp,
          });
        }
        result = { kind: proposal.kind, createdTaskCount: steps.length };
      } else if (proposal.kind === 'reschedule') {
        const payload = proposal.payload as unknown as components['schemas']['RescheduleProposal'];
        await assertNoConflict(payload.start_at, payload.end_at, payload.target_id, database);
        const target = await database.calendarBlocks.get(payload.target_id);
        if (!target) throw new ProposalStateError('需要改期的日程不存在。');
        await database.calendarBlocks.update(target.id, {
          startAt: payload.start_at,
          endAt: payload.end_at,
          updatedAt: nowIso(),
        });
        result = { kind: proposal.kind, createdTaskCount: 0 };
      } else {
        const payload = proposal.payload as unknown as components['schemas']['CancelProposal'];
        const target = await database.calendarBlocks.get(payload.target_id);
        if (!target) throw new ProposalStateError('需要取消的日程不存在。');
        await database.calendarBlocks.update(target.id, { status: 'cancelled', updatedAt: nowIso() });
        await database.tasks.update(target.taskId, { status: 'cancelled', updatedAt: nowIso() });
        result = { kind: proposal.kind, createdTaskCount: 0 };
      }

      await database.proposals.update(proposal.id, { status: 'confirmed', resolvedAt: nowIso() });
    },
  );
  broadcastDataChange();
  return result;
}

function validateBreakdownPayload(payload: Record<string, unknown>): BreakdownProposalPayload {
  const candidate = payload as unknown as Partial<BreakdownProposalPayload>;
  const steps = candidate.steps;
  if (
    candidate.kind !== 'breakdown' ||
    typeof candidate.title !== 'string' ||
    !candidate.title.trim() ||
    typeof candidate.start_at !== 'string' ||
    Number.isNaN(new Date(candidate.start_at).getTime()) ||
    !['low', 'medium', 'high'].includes(candidate.priority ?? '') ||
    !Array.isArray(steps) ||
    steps.length < 1 ||
    steps.length > 8 ||
    steps.some(
      (step) =>
        typeof step.title !== 'string' ||
        !step.title.trim() ||
        !Number.isInteger(step.estimated_minutes) ||
        step.estimated_minutes < 5 ||
        step.estimated_minutes > 1440,
    )
  ) {
    throw new ProposalStateError('拆分草案内容无效，请检查步骤名称和预计时长。');
  }
  return {
    kind: 'breakdown',
    title: candidate.title.trim(),
    start_at: candidate.start_at,
    priority: candidate.priority as BreakdownProposalPayload['priority'],
    rationale: typeof candidate.rationale === 'string' ? candidate.rationale : '用户编辑的拆分草案。',
    steps: steps.map((step) => ({
      title: step.title.trim(),
      estimated_minutes: step.estimated_minutes,
    })),
  };
}

export async function updateBreakdownProposal(
  proposalId: string,
  payload: BreakdownProposalPayload,
  database: AliceDatabase = db,
): Promise<void> {
  const proposal = await database.proposals.get(proposalId);
  if (!proposal || proposal.status !== 'pending' || proposal.kind !== 'breakdown') {
    throw new ProposalStateError('这个拆分草案已经处理或不存在。');
  }
  if (new Date(proposal.expiresAt).getTime() <= Date.now()) {
    await database.proposals.update(proposal.id, { status: 'expired', resolvedAt: nowIso() });
    throw new ProposalStateError('这个拆分草案已经过期，请重新生成。');
  }
  const validated = validateBreakdownPayload(payload as unknown as Record<string, unknown>);
  await database.proposals.update(proposalId, { payload: validated as unknown as Record<string, unknown> });
  broadcastDataChange();
}

export async function rejectProposal(
  proposalId: string,
  database: AliceDatabase = db,
): Promise<void> {
  const proposal = await database.proposals.get(proposalId);
  if (!proposal || proposal.status !== 'pending') throw new ProposalStateError('草案已经处理。');
  if (new Date(proposal.expiresAt).getTime() <= Date.now()) {
    await database.proposals.update(proposal.id, { status: 'expired', resolvedAt: nowIso() });
    throw new ProposalStateError('这个草案已经过期。');
  }
  await database.proposals.update(proposalId, { status: 'rejected', resolvedAt: nowIso() });
  broadcastDataChange();
}

async function assertNoConflict(
  startAt: string,
  endAt: string,
  ignoredId: string | undefined,
  database: AliceDatabase,
): Promise<void> {
  const blocks = await database.calendarBlocks.where('status').anyOf('planned', 'in_progress').toArray();
  const start = new Date(startAt).getTime();
  const end = new Date(endAt).getTime();
  if (end <= start) throw new ScheduleConflictError('结束时间必须晚于开始时间。');
  const conflict = blocks.some(
    (block) =>
      block.id !== ignoredId &&
      start < new Date(block.endAt).getTime() &&
      end > new Date(block.startAt).getTime(),
  );
  if (conflict) throw new ScheduleConflictError('这个时间与已有日程冲突，请换一个时间。');
}

async function validateJointMoves(
  moves: ScheduleMove[], database: AliceDatabase, addition?: AdjustSchedulePayload,
): Promise<void> {
  if (!Array.isArray(moves) || moves.length < 1 || moves.length > 20) throw new ProposalStateError('调整草案缺少有效的变更。');
  const ids = new Set(moves.map((move) => move.block_id));
  if (ids.size !== moves.length) throw new ProposalStateError('调整草案包含重复日程。');
  const blocks = await database.calendarBlocks.where('status').anyOf('planned', 'in_progress').toArray();
  const ranges = blocks.filter((block) => !ids.has(block.id)).map((block) => ({ start: Date.parse(block.startAt), end: Date.parse(block.endAt) }));
  for (const move of moves) {
    const original = await database.calendarBlocks.get(move.block_id);
    if (!original || !['planned', 'missed'].includes(original.status)) throw new ProposalStateError('需要调整的日程已变化，请重新生成草案。');
    if (Date.parse(original.startAt) !== Date.parse(move.from_start_at) || Date.parse(original.endAt) !== Date.parse(move.from_end_at)) {
      throw new ProposalStateError('原日程已变化，请重新生成调整草案。');
    }
    const start = Date.parse(move.start_at);
    const end = Date.parse(move.end_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < Date.now() || end <= start) throw new ProposalStateError('草案包含过去或无效的时间。');
    if (end - start !== Date.parse(original.endAt) - Date.parse(original.startAt)) throw new ProposalStateError('调整不能改变原任务时长。');
    ranges.push({ start, end });
  }
  if (addition) {
    const start = Date.parse(addition.start_at);
    const end = Date.parse(addition.end_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < Date.now() || end <= start) throw new ProposalStateError('新任务时间无效。');
    ranges.push({ start, end });
  }
  for (let index = 0; index < ranges.length; index += 1) {
    if (ranges.slice(index + 1).some((other) => ranges[index].start < other.end && ranges[index].end > other.start)) {
      throw new ScheduleConflictError('联合调整与其他日程冲突，请重新规划。');
    }
  }
}

export async function createShiftGroupProposal(
  blockId: string, minutes = 10, database: AliceDatabase = db,
): Promise<StoredProposal> {
  const block = await database.calendarBlocks.get(blockId);
  if (!block || !['planned', 'missed'].includes(block.status)) throw new ProposalStateError('当前任务不能延后。');
  const task = await database.tasks.get(block.taskId);
  let group = [block];
  if (task?.parentTaskId) {
    const siblings = await database.tasks.where('parentTaskId').equals(task.parentTaskId).toArray();
    const siblingIds = new Set(siblings.map((item) => item.id));
    const all = await database.calendarBlocks.where('status').anyOf('planned', 'missed').toArray();
    group = all.filter((item) => siblingIds.has(item.taskId) && Date.parse(item.startAt) >= Date.parse(block.startAt));
  }
  const firstStart = Math.max(Date.now() + minutes * 60_000, Date.parse(block.startAt) + minutes * 60_000);
  const delta = firstStart - Date.parse(block.startAt);
  const moves = group.sort((a, b) => a.startAt.localeCompare(b.startAt)).map((item) => ({
    block_id: item.id,
    title: item.title,
    from_start_at: item.startAt,
    from_end_at: item.endAt,
    start_at: new Date(Date.parse(item.startAt) + delta).toISOString(),
    end_at: new Date(Date.parse(item.endAt) + delta).toISOString(),
  }));
  await validateJointMoves(moves, database);
  const createdAt = new Date();
  const proposal: StoredProposal = {
    id: newId(), messageId: `manual-${blockId}`, kind: 'shift_group', status: 'pending',
    payload: { kind: 'shift_group', title: block.title, rationale: '延后当前步骤，并按原间隔顺延后续未开始步骤。', moves },
    createdAt: createdAt.toISOString(), expiresAt: addMinutes(createdAt, 24 * 60).toISOString(),
  };
  await database.proposals.add(proposal);
  broadcastDataChange();
  return proposal;
}

export async function createManualScheduleProposal(
  title: string,
  startAt: Date,
  durationMinutes: number,
  timezone: string,
  repeatDaily: boolean,
  database: AliceDatabase = db,
): Promise<StoredProposal> {
  const cleanTitle = title.trim();
  if (!cleanTitle || cleanTitle.length > 200) throw new ProposalStateError('请填写不超过 200 字的任务名称。');
  if (!Number.isFinite(startAt.getTime()) || startAt.getTime() < Date.now() - 60_000) {
    throw new ProposalStateError('请选择现在或之后的开始时间。');
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 1440) {
    throw new ProposalStateError('任务时长需在 5–1440 分钟之间。');
  }
  const startDate = dateInTimezone(startAt, timezone);
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(startAt);
  const timeField = (type: string) => timeParts.find((part) => part.type === type)?.value ?? '00';
  const payload: ApiProposal = repeatDaily ? {
    kind: 'recurrence', title: cleanTitle, rationale: '手动安排',
    periods: [{ name: '日常安排', start_date: startDate, end_date: null, rules: [{
      title: cleanTitle, frequency: 'daily', interval: 1, weekdays: [], month_days: [],
      start_time: `${timeField('hour')}:${timeField('minute')}`, duration_minutes: durationMinutes, time_source: 'user',
    }] }],
  } : {
    kind: 'create_schedule', title: cleanTitle, start_at: startAt.toISOString(),
    end_at: addMinutes(startAt, durationMinutes).toISOString(), estimated_minutes: durationMinutes,
    priority: 'medium', rationale: '手动安排',
  };
  if (repeatDaily) validateRecurrenceProposal(payload as RecurrenceProposalPayload);
  else await assertNoConflict(
    (payload as components['schemas']['CreateScheduleProposal']).start_at,
    (payload as components['schemas']['CreateScheduleProposal']).end_at,
    undefined, database,
  );
  const createdAt = new Date();
  const proposal: StoredProposal = {
    id: newId(), messageId: 'manual-input', kind: payload.kind,
    payload: payload as unknown as Record<string, unknown>, status: 'pending',
    createdAt: createdAt.toISOString(), expiresAt: addMinutes(createdAt, 24 * 60).toISOString(),
  };
  await database.proposals.add(proposal);
  broadcastDataChange();
  return proposal;
}

export async function quickAddToday(
  title: string,
  timezone: string,
  database: AliceDatabase = db,
  recurrence?: RecurrenceRule,
): Promise<void> {
  const start = new Date();
  start.setSeconds(0, 0);
  const end = addMinutes(start, 25);
  const timestamp = nowIso();
  const taskId = newId();
  const seriesId = recurrence ? newId() : undefined;
  const next = recurrence ? new Date(recurrence.nextStartAt) : undefined;
  const nextParts = next ? new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(next) : [];
  const nextField = (type: string) => nextParts.find((part) => part.type === type)?.value ?? '00';
  const nextDate = next ? dateInTimezone(next, timezone) : '';
  const nextWeekday = next ? ((new Date(`${nextDate}T00:00:00Z`).getUTCDay() + 6) % 7) + 1 : 1;
  const plan: RecurrencePlan | undefined = seriesId && recurrence ? {
    id: seriesId, title: title.trim(), timezone, excludedKeys: [],
    periods: [{ name: '日常安排', start_date: nextDate, end_date: recurrence.endAt
      ? dateInTimezone(new Date(recurrence.endAt), timezone) : null, rules: [{
      title: title.trim(), frequency: recurrence.frequency, interval: recurrence.interval,
      weekdays: recurrence.frequency === 'weekly' ? (recurrence.weekdays?.length ? recurrence.weekdays : [nextWeekday]) : [],
      month_days: [], start_time: `${nextField('hour')}:${nextField('minute')}`,
      duration_minutes: 25, time_source: 'user',
    }] }], createdAt: timestamp, updatedAt: timestamp,
  } : undefined;
  await database.transaction('rw', [database.tasks, database.calendarBlocks, database.recurrencePlans], async () => {
    await database.tasks.add({
      id: taskId,
      seriesId,
      title: title.trim(),
      notes: '',
      status: 'planned',
      priority: 'medium',
      estimatedMinutes: 25,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await database.calendarBlocks.add({
      id: newId(),
      taskId,
      seriesId,
      occurrenceKey: seriesId ? `${seriesId}:manual:${dateInTimezone(start, timezone)}` : undefined,
      title: title.trim(),
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timezone,
      status: 'planned',
      reminderMinutesBefore: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    if (plan) {
      await database.recurrencePlans.add(plan);
      await materializePlan(plan, database, start, false);
    }
  });
  broadcastDataChange();
}

function nextRecurrenceStart(rule: RecurrenceRule): string {
  const next = new Date(rule.nextStartAt);
  if (rule.frequency === 'weekly') next.setDate(next.getDate() + 7 * rule.interval);
  else next.setDate(next.getDate() + rule.interval);
  return next.toISOString();
}

async function scheduleNextOccurrence(
  block: CalendarBlock,
  task: Task,
  database: AliceDatabase,
): Promise<boolean> {
  const rule = task.recurrence;
  if (!rule) return false;
  const nextStartAt = new Date(rule.nextStartAt);
  if (rule.endAt && nextStartAt.getTime() > new Date(rule.endAt).getTime()) return false;
  const duration = Math.max(5, differenceInMinutes(new Date(block.endAt), new Date(block.startAt)));
  const timestamp = nowIso();
  await database.calendarBlocks.add({
    id: newId(),
    taskId: task.id,
    title: task.title,
    startAt: nextStartAt.toISOString(),
    endAt: addMinutes(nextStartAt, duration).toISOString(),
    timezone: block.timezone,
    status: 'planned',
    reminderMinutesBefore: block.reminderMinutesBefore,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await database.tasks.update(task.id, {
    status: 'planned',
    recurrence: { ...rule, nextStartAt: nextRecurrenceStart(rule) },
    updatedAt: timestamp,
  });
  return true;
}

async function appendExecution(
  block: CalendarBlock,
  event: ExecutionEvent,
  metadata: ExecutionRecord['metadata'],
  database: AliceDatabase,
): Promise<void> {
  await database.executionRecords.add({
    id: newId(),
    taskId: block.taskId,
    blockId: block.id,
    event,
    occurredAt: nowIso(),
    metadata,
  });
}

export async function startBlock(blockId: string, database: AliceDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [database.calendarBlocks, database.tasks, database.executionRecords],
    async () => {
      const block = await database.calendarBlocks.get(blockId);
      if (!block || block.status !== 'planned') return;
      await database.calendarBlocks.update(blockId, { status: 'in_progress', updatedAt: nowIso() });
      await database.tasks.update(block.taskId, { status: 'in_progress', updatedAt: nowIso() });
      await appendExecution(
        block,
        'started',
        { startDelayMinutes: differenceInMinutes(new Date(), new Date(block.startAt)) },
        database,
      );
    },
  );
  broadcastDataChange();
}

export async function updateTaskFirstAction(taskId: string, firstAction: string, database: AliceDatabase = db): Promise<void> {
  const task = await database.tasks.get(taskId);
  if (!task) throw new Error('这项任务已不存在。');
  await database.tasks.update(taskId, { firstAction: firstAction.trim().slice(0, 120), updatedAt: nowIso() });
  broadcastDataChange();
}

export async function completeBlock(blockId: string, database: AliceDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [database.calendarBlocks, database.tasks, database.executionRecords],
    async () => {
      const block = await database.calendarBlocks.get(blockId);
      if (!block || block.status === 'completed' || block.status === 'cancelled') return;
      const task = await database.tasks.get(block.taskId);
      const started = await database.executionRecords
        .where('blockId')
        .equals(block.id)
        .and((record) => record.event === 'started' || record.event === 'resumed')
        .last();
      const actualMinutes = started
        ? Math.max(1, differenceInMinutes(new Date(), new Date(started.occurredAt)))
        : 0;
      await database.calendarBlocks.update(blockId, { status: 'completed', updatedAt: nowIso() });
      const hasNextOccurrence = task ? await scheduleNextOccurrence(block, task, database) : false;
      if (!hasNextOccurrence) {
        await database.tasks.update(block.taskId, { status: 'completed', updatedAt: nowIso() });
      }
      if (task?.parentTaskId) {
        const siblings = await database.tasks.where('parentTaskId').equals(task.parentTaskId).toArray();
        const allCompleted = siblings.every(
          (sibling) => sibling.id === task.id || sibling.status === 'completed',
        );
        if (allCompleted) {
          await database.tasks.update(task.parentTaskId, { status: 'completed', updatedAt: nowIso() });
        }
      }
      await appendExecution(block, 'completed', { actualMinutes }, database);
    },
  );
  broadcastDataChange();
}

export async function postponeBlock(
  blockId: string,
  minutes = 10,
  database: AliceDatabase = db,
): Promise<void> {
  await database.transaction(
    'rw',
    [database.calendarBlocks, database.executionRecords],
    async () => {
      const block = await database.calendarBlocks.get(blockId);
      if (!block || block.status === 'completed' || block.status === 'cancelled') return;
      await database.calendarBlocks.update(blockId, {
        startAt: addMinutes(new Date(block.startAt), minutes).toISOString(),
        endAt: addMinutes(new Date(block.endAt), minutes).toISOString(),
        status: 'planned',
        updatedAt: nowIso(),
      });
      await appendExecution(block, 'postponed', { minutes }, database);
    },
  );
  broadcastDataChange();
}

export async function markMissedBlocks(
  now = new Date(),
  database: AliceDatabase = db,
): Promise<CalendarBlock[]> {
  const overdue = await database.calendarBlocks
    .where('status')
    .equals('planned')
    .and((block) => new Date(block.startAt).getTime() < now.getTime())
    .toArray();
  if (!overdue.length) return [];
  await database.transaction('rw', [database.calendarBlocks, database.executionRecords], async () => {
    for (const block of overdue) {
      await database.calendarBlocks.update(block.id, { status: 'missed', updatedAt: nowIso() });
      await appendExecution(block, 'missed', { overdueMinutes: differenceInMinutes(now, new Date(block.startAt)) }, database);
    }
  });
  broadcastDataChange();
  return overdue.map((block) => ({ ...block, status: 'missed' }));
}

/** A missed block becomes stale after its planned end plus the larger of 30 minutes or its duration. */
export function isStaleMissedBlock(block: CalendarBlock, now = new Date()): boolean {
  if (block.status !== 'missed') return false;
  const start = Date.parse(block.startAt);
  const end = Date.parse(block.endAt);
  const duration = Math.max(1, end - start);
  const staleAt = end + Math.max(30 * 60_000, duration);
  return now.getTime() >= staleAt;
}

export function missedAgeMinutes(block: CalendarBlock, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(block.startAt)) / 60_000));
}

export async function recordReminderOnce(id: string, database: AliceDatabase = db): Promise<boolean> {
  return database.transaction('rw', database.reminderReceipts, async () => {
    if (await database.reminderReceipts.get(id)) return false;
    await database.reminderReceipts.add({ id, deliveredAt: nowIso() });
    return true;
  });
}

export async function rescheduleMissedBlock(
  blockId: string,
  minutesFromNow = 10,
  timezone?: string,
  database: AliceDatabase = db,
): Promise<void> {
  await database.transaction('rw', [database.calendarBlocks, database.executionRecords], async () => {
    const block = await database.calendarBlocks.get(blockId);
    if (!block || block.status !== 'missed') return;
    const duration = Math.max(5, differenceInMinutes(new Date(block.endAt), new Date(block.startAt)));
    const start = addMinutes(new Date(), minutesFromNow);
    const end = addMinutes(start, duration);
    await assertNoConflict(start.toISOString(), end.toISOString(), undefined, database);
    const timestamp = nowIso();
    await database.calendarBlocks.add({
      ...block,
      id: newId(),
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timezone: timezone ?? block.timezone,
      status: 'planned',
      rescheduledFromBlockId: block.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    await appendExecution(block, 'resumed', { minutes: minutesFromNow }, database);
  });
  broadcastDataChange();
}

/** Create a small recovery block while preserving the original missed block as history. */
export async function recoverMissedBlock(
  blockId: string,
  durationMinutes: 10 | 25 = 10,
  timezone?: string,
  database: AliceDatabase = db,
): Promise<CalendarBlock> {
  let created: CalendarBlock | undefined;
  await database.transaction('rw', [database.calendarBlocks, database.executionRecords], async () => {
    const block = await database.calendarBlocks.get(blockId);
    if (!block || block.status !== 'missed') throw new ProposalStateError('这项任务已经重新安排或不再可恢复。');
    const start = addMinutes(new Date(), 1);
    const end = addMinutes(start, durationMinutes);
    await assertNoConflict(start.toISOString(), end.toISOString(), undefined, database);
    const timestamp = nowIso();
    created = {
      ...block,
      id: newId(),
      seriesId: undefined,
      occurrenceKey: undefined,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timezone: timezone ?? block.timezone,
      status: 'planned',
      rescheduledFromBlockId: block.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await database.calendarBlocks.add(created);
    await appendExecution(block, 'resumed', { minutes: 1, recoveryMinutes: durationMinutes }, database);
  });
  broadcastDataChange();
  if (!created) throw new ProposalStateError('无法创建恢复任务。');
  return created;
}

/** Permanently remove one schedule occurrence and its execution history. */
export async function deleteTaskBlock(
  blockId: string,
  database: AliceDatabase = db,
): Promise<void> {
  await database.transaction('rw', [database.calendarBlocks, database.executionRecords, database.tasks, database.recurrencePlans], async () => {
    const block = await database.calendarBlocks.get(blockId);
    if (!block) return;
    if (block.seriesId && block.occurrenceKey) {
      const plan = await database.recurrencePlans.get(block.seriesId);
      if (plan && !plan.excludedKeys.includes(block.occurrenceKey)) {
        await database.recurrencePlans.update(plan.id, {
          excludedKeys: [...plan.excludedKeys, block.occurrenceKey], updatedAt: nowIso(),
        });
      }
    }
    await database.executionRecords.where('blockId').equals(blockId).delete();
    await database.calendarBlocks.delete(blockId);
    const remaining = await database.calendarBlocks.where('taskId').equals(block.taskId).count();
    if (remaining === 0) await database.tasks.delete(block.taskId);
  });
  broadcastDataChange();
}

export async function updatePreferences(
  changes: Partial<Omit<UserPreferences, 'id'>>,
  database: AliceDatabase = db,
): Promise<void> {
  await database.preferences.update('default', changes);
  broadcastDataChange();
}

export async function updateBlockReminder(
  blockId: string,
  reminderOverrideMinutes: number | undefined,
  database: AliceDatabase = db,
): Promise<void> {
  const block = await database.calendarBlocks.get(blockId);
  if (!block) throw new Error('找不到这项日程。');
  if (reminderOverrideMinutes !== undefined && reminderOverrideMinutes !== -1
    && (!Number.isInteger(reminderOverrideMinutes) || reminderOverrideMinutes < 0 || reminderOverrideMinutes > 120)) {
    throw new Error('提醒时间无效。');
  }
  if (reminderOverrideMinutes === undefined) delete block.reminderOverrideMinutes;
  else block.reminderOverrideMinutes = reminderOverrideMinutes;
  block.updatedAt = nowIso();
  await database.calendarBlocks.put(block);
  broadcastDataChange();
}

export async function exportData(database: AliceDatabase = db): Promise<AliceBackup> {
  const [tasks, calendarBlocks, executionRecords, messages, proposals, preferences, notes, reminderReceipts, recurrencePlans] =
    await Promise.all([
      database.tasks.toArray(),
      database.calendarBlocks.toArray(),
      database.executionRecords.toArray(),
      database.messages.toArray(),
      database.proposals.toArray(),
      database.preferences.toArray(),
      database.notes.toArray(),
      database.reminderReceipts.toArray(),
      database.recurrencePlans.toArray(),
    ]);
  return {
    schemaVersion: 9,
    exportedAt: nowIso(),
    tasks,
    calendarBlocks,
    executionRecords,
    messages,
    proposals,
    preferences,
    notes,
    reminderReceipts,
    recurrencePlans,
  };
}

function isBackup(value: unknown): value is AliceBackup {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AliceBackup>;
  return (
    [1, 2, 3, 4, 5, 6, 7, 8, 9].includes(candidate.schemaVersion ?? 0) &&
    Array.isArray(candidate.tasks) &&
    Array.isArray(candidate.calendarBlocks) &&
    Array.isArray(candidate.executionRecords) &&
    Array.isArray(candidate.messages) &&
    Array.isArray(candidate.proposals) &&
    Array.isArray(candidate.preferences) &&
    ((candidate.schemaVersion ?? 0) < 5 || Array.isArray(candidate.notes)) &&
    ((candidate.schemaVersion ?? 0) < 9 || Array.isArray(candidate.recurrencePlans))
  );
}

export async function importData(value: unknown, database: AliceDatabase = db): Promise<void> {
  if (!isBackup(value)) throw new Error('这不是有效的 Alice v0.1 备份。');
  const contentTables = database.tables.filter((table) => table.name !== 'syncState');
  await database.transaction(
    'rw',
    database.tables,
    async () => {
      await Promise.all(contentTables.map((table) => table.clear()));
      await database.tasks.bulkPut(value.tasks);
      await database.calendarBlocks.bulkPut(value.calendarBlocks);
      await database.executionRecords.bulkPut(value.executionRecords);
      await database.messages.bulkPut(value.messages);
      await database.proposals.bulkPut(value.proposals);
      await database.notes.bulkPut(value.notes ?? []);
      await database.reminderReceipts.bulkPut(value.reminderReceipts ?? []);
      await database.recurrencePlans.bulkPut(value.recurrencePlans ?? []);
      await database.preferences.bulkPut(
        value.preferences.length > 0
          ? value.preferences.map((preferences) => ({ ...defaultPreferences, ...preferences }))
          : [defaultPreferences],
      );
      await database.syncState.toCollection().modify({ enabled: false, revision: 0, backup: null });
    },
  );
  broadcastDataChange();
}

export async function clearAllData(database: AliceDatabase = db): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.filter((table) => table.name !== 'syncState').map((table) => table.clear()));
    await database.preferences.put(defaultPreferences);
    await database.syncState.toCollection().modify({ enabled: false, revision: 0, backup: null });
  });
  broadcastDataChange();
}

export async function applySyncedBackup(
  value: AliceBackup,
  accountId: string,
  revision: number,
  shadow: AliceBackup,
  database: AliceDatabase = db,
  expectedLocal?: AliceBackup,
): Promise<void> {
  if (!isBackup(value)) throw new Error('云端数据格式不受支持。');
  await database.transaction('rw', database.tables, async () => {
    if (expectedLocal) {
      const current = await exportData(database);
      const contentKeys = [
        'tasks', 'calendarBlocks', 'executionRecords', 'messages', 'proposals',
        'notes', 'reminderReceipts', 'recurrencePlans', 'preferences',
      ] as const;
      if (contentKeys.some((key) => JSON.stringify(current[key]) !== JSON.stringify(expectedLocal[key]))) {
        throw new Error('同步时本机内容发生变化；已停止替换，避免丢失编辑。');
      }
    }
    await Promise.all(database.tables.filter((table) => table.name !== 'syncState').map((table) => table.clear()));
    await database.tasks.bulkPut(value.tasks);
    await database.calendarBlocks.bulkPut(value.calendarBlocks);
    await database.executionRecords.bulkPut(value.executionRecords);
    await database.messages.bulkPut(value.messages);
    await database.proposals.bulkPut(value.proposals);
    await database.notes.bulkPut(value.notes);
    await database.reminderReceipts.bulkPut(value.reminderReceipts ?? []);
    await database.recurrencePlans.bulkPut(value.recurrencePlans ?? []);
    await database.preferences.bulkPut(value.preferences.length
      ? value.preferences.map((item) => ({ ...defaultPreferences, ...item }))
      : [defaultPreferences]);
    await database.syncState.put({ id: accountId, revision, backup: shadow, enabled: true });
  });
  broadcastDataChange();
}
