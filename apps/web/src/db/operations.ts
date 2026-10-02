import type { components } from '@alice/contracts';
import { addMinutes, differenceInMinutes } from 'date-fns';

import type {
  AliceBackup,
  CalendarBlock,
  ConversationMessage,
  ExecutionEvent,
  ExecutionRecord,
  StoredProposal,
  Task,
  UserPreferences,
} from '../domain/types';
import { broadcastDataChange } from '../services/broadcast';
import { AliceDatabase, db, defaultPreferences } from './database';

type ApiProposal =
  | components['schemas']['CreateScheduleProposal']
  | components['schemas']['RescheduleProposal']
  | components['schemas']['CancelProposal'];

export class ProposalStateError extends Error {}
export class ScheduleConflictError extends Error {}

const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

export async function addMessage(
  role: ConversationMessage['role'],
  content: string,
  provider?: string,
  database: AliceDatabase = db,
): Promise<ConversationMessage> {
  const message: ConversationMessage = { id: newId(), role, content, createdAt: nowIso(), provider };
  await database.messages.add(message);
  broadcastDataChange();
  return message;
}

export async function storeProposals(
  messageId: string,
  proposals: ApiProposal[],
  database: AliceDatabase = db,
): Promise<StoredProposal[]> {
  const createdAt = new Date();
  const rows = proposals.map<StoredProposal>((proposal) => ({
    id: newId(),
    messageId,
    kind: proposal.kind,
    payload: proposal as unknown as Record<string, unknown>,
    status: 'pending',
    createdAt: createdAt.toISOString(),
    expiresAt: addMinutes(createdAt, 24 * 60).toISOString(),
  }));
  await database.proposals.bulkAdd(rows);
  broadcastDataChange();
  return rows;
}

export async function confirmProposal(
  proposalId: string,
  timezone: string,
  database: AliceDatabase = db,
): Promise<void> {
  await database.transaction(
    'rw',
    [database.proposals, database.tasks, database.calendarBlocks],
    async () => {
      const proposal = await database.proposals.get(proposalId);
      if (!proposal || proposal.status !== 'pending') {
        throw new ProposalStateError('这个草案已经处理或不存在。');
      }
      if (new Date(proposal.expiresAt).getTime() <= Date.now()) {
        await database.proposals.update(proposal.id, { status: 'expired', resolvedAt: nowIso() });
        throw new ProposalStateError('这个草案已经过期，请重新生成。');
      }

      if (proposal.kind === 'create_schedule') {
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
      } else {
        const payload = proposal.payload as unknown as components['schemas']['CancelProposal'];
        const target = await database.calendarBlocks.get(payload.target_id);
        if (!target) throw new ProposalStateError('需要取消的日程不存在。');
        await database.calendarBlocks.update(target.id, { status: 'cancelled', updatedAt: nowIso() });
        await database.tasks.update(target.taskId, { status: 'cancelled', updatedAt: nowIso() });
      }

      await database.proposals.update(proposal.id, { status: 'confirmed', resolvedAt: nowIso() });
    },
  );
  broadcastDataChange();
}

export async function rejectProposal(
  proposalId: string,
  database: AliceDatabase = db,
): Promise<void> {
  const proposal = await database.proposals.get(proposalId);
  if (!proposal || proposal.status !== 'pending') throw new ProposalStateError('草案已经处理。');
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

export async function quickAddToday(
  title: string,
  timezone: string,
  database: AliceDatabase = db,
): Promise<void> {
  const start = new Date();
  start.setSeconds(0, 0);
  const end = addMinutes(start, 25);
  const timestamp = nowIso();
  const taskId = newId();
  await database.transaction('rw', [database.tasks, database.calendarBlocks], async () => {
    await database.tasks.add({
      id: taskId,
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
      title: title.trim(),
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      timezone,
      status: 'planned',
      reminderMinutesBefore: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  });
  broadcastDataChange();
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

export async function completeBlock(blockId: string, database: AliceDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [database.calendarBlocks, database.tasks, database.executionRecords],
    async () => {
      const block = await database.calendarBlocks.get(blockId);
      if (!block || block.status === 'completed' || block.status === 'cancelled') return;
      const started = await database.executionRecords
        .where('blockId')
        .equals(block.id)
        .and((record) => record.event === 'started' || record.event === 'resumed')
        .last();
      const actualMinutes = started
        ? Math.max(1, differenceInMinutes(new Date(), new Date(started.occurredAt)))
        : 0;
      await database.calendarBlocks.update(blockId, { status: 'completed', updatedAt: nowIso() });
      await database.tasks.update(block.taskId, { status: 'completed', updatedAt: nowIso() });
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

export async function updatePreferences(
  changes: Partial<Omit<UserPreferences, 'id'>>,
  database: AliceDatabase = db,
): Promise<void> {
  await database.preferences.update('default', changes);
  broadcastDataChange();
}

export async function exportData(database: AliceDatabase = db): Promise<AliceBackup> {
  const [tasks, calendarBlocks, executionRecords, messages, proposals, preferences] =
    await Promise.all([
      database.tasks.toArray(),
      database.calendarBlocks.toArray(),
      database.executionRecords.toArray(),
      database.messages.toArray(),
      database.proposals.toArray(),
      database.preferences.toArray(),
    ]);
  return {
    schemaVersion: 1,
    exportedAt: nowIso(),
    tasks,
    calendarBlocks,
    executionRecords,
    messages,
    proposals,
    preferences,
  };
}

function isBackup(value: unknown): value is AliceBackup {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AliceBackup>;
  return (
    candidate.schemaVersion === 1 &&
    Array.isArray(candidate.tasks) &&
    Array.isArray(candidate.calendarBlocks) &&
    Array.isArray(candidate.executionRecords) &&
    Array.isArray(candidate.messages) &&
    Array.isArray(candidate.proposals) &&
    Array.isArray(candidate.preferences)
  );
}

export async function importData(value: unknown, database: AliceDatabase = db): Promise<void> {
  if (!isBackup(value)) throw new Error('这不是有效的 Alice v0.1 备份。');
  await database.transaction(
    'rw',
    database.tables,
    async () => {
      await Promise.all(database.tables.map((table) => table.clear()));
      await database.tasks.bulkPut(value.tasks);
      await database.calendarBlocks.bulkPut(value.calendarBlocks);
      await database.executionRecords.bulkPut(value.executionRecords);
      await database.messages.bulkPut(value.messages);
      await database.proposals.bulkPut(value.proposals);
      await database.preferences.bulkPut(
        value.preferences.length > 0 ? value.preferences : [defaultPreferences],
      );
    },
  );
  broadcastDataChange();
}

export async function clearAllData(database: AliceDatabase = db): Promise<void> {
  await database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((table) => table.clear()));
    await database.preferences.put(defaultPreferences);
  });
  broadcastDataChange();
}

