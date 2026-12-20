import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AliceDatabase, initializeDatabase } from './database';
import {
  confirmProposal,
  exportData,
  importData,
  ProposalStateError,
  quickAddToday,
  createManualScheduleProposal,
  startBlock,
  completeBlock,
  markMissedBlocks,
  rescheduleMissedBlock,
  createShiftGroupProposal,
  isStaleMissedBlock,
  recoverMissedBlock,
  storeProposals,
  recordReminderOnce,
  updateBreakdownProposal,
  ensureRecurrenceOccurrences,
  deleteTaskBlock,
  updateRecurrenceProposal,
  updateBlockReminder,
} from './operations';
import type { BreakdownProposalPayload, RecurrenceProposalPayload } from '../domain/types';
import { addCalendarDays, dateInTimezone, localDateTimeToIso } from '../domain/recurrence';

let database: AliceDatabase;

beforeEach(async () => {
  database = new AliceDatabase(`alice-test-${crypto.randomUUID()}`);
  await initializeDatabase(database);
});

afterEach(async () => {
  await database.delete();
});

describe('proposal transaction', () => {
  const recurringDraft = (): RecurrenceProposalPayload => {
    const start = addCalendarDays(dateInTimezone(new Date(), 'Asia/Shanghai'), 1);
    return { kind: 'recurrence', title: '每天健身', rationale: '测试', periods: [{
      name: '日常', start_date: start, end_date: addCalendarDays(start, 6), rules: [{
        title: '健身', frequency: 'daily', interval: 1, weekdays: [], month_days: [],
        start_time: '20:00', duration_minutes: 30, time_source: 'suggested',
      }],
    }] };
  };

  async function addRecurringDraft(payload = recurringDraft()) {
    await database.proposals.add({
      id: 'repeat-1', messageId: 'm1', kind: 'recurrence', status: 'pending',
      payload: payload as unknown as Record<string, unknown>,
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
  }

  it('周期草案可修改、确认、去重，并保留删除的单次例外', async () => {
    const payload = recurringDraft();
    await addRecurringDraft(payload);
    await updateRecurrenceProposal('repeat-1', { ...payload, title: '每晚健身' }, database);
    const result = await confirmProposal('repeat-1', 'Asia/Shanghai', database);
    expect(result.kind).toBe('recurrence');
    expect(await database.recurrencePlans.count()).toBe(1);
    expect(await database.calendarBlocks.count()).toBe(7);
    expect(await ensureRecurrenceOccurrences(database)).toBe(0);
    const first = (await database.calendarBlocks.toArray())[0];
    await deleteTaskBlock(first.id, database);
    expect(await ensureRecurrenceOccurrences(database)).toBe(0);
    expect(await database.calendarBlocks.count()).toBe(6);
    const backup = await exportData(database);
    expect(backup.recurrencePlans).toHaveLength(1);
    await importData(backup, database);
    expect(await database.recurrencePlans.count()).toBe(1);
    expect(await ensureRecurrenceOccurrences(database)).toBe(0);
    await expect(confirmProposal('repeat-1', 'Asia/Shanghai', database)).rejects.toBeInstanceOf(ProposalStateError);
  });

  it('周期草案有冲突时整批回滚，不写入部分任务', async () => {
    const payload = recurringDraft();
    await addRecurringDraft(payload);
    const start = localDateTimeToIso(payload.periods[0].start_date, '20:00', 'Asia/Shanghai');
    await database.calendarBlocks.add({
      id: 'external-repeat', taskId: 'meeting', title: '会议', startAt: start,
      endAt: new Date(Date.parse(start) + 30 * 60_000).toISOString(),
      timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    await expect(confirmProposal('repeat-1', 'Asia/Shanghai', database)).rejects.toThrow('冲突');
    expect(await database.recurrencePlans.count()).toBe(0);
    expect(await database.tasks.count()).toBe(0);
    expect((await database.proposals.get('repeat-1'))?.status).toBe('pending');
  });

  it('同一规划的新草案替代旧草案，旧版不可确认', async () => {
    const time = new Date(Date.now() + 3_600_000).toISOString();
    const proposal = (title: string) => ({ kind: 'create_schedule' as const, title, start_at: time,
      end_at: new Date(Date.parse(time) + 1_800_000).toISOString(), estimated_minutes: 30,
      priority: 'medium' as const, rationale: '测试' });
    const first = await storeProposals('m1', [proposal('旧版')], database, 'planning-1');
    const second = await storeProposals('m2', [proposal('新版')], database, 'planning-1');
    expect((await database.proposals.get(first[0].id))?.status).toBe('superseded');
    expect((await database.proposals.get(second[0].id))?.status).toBe('pending');
    await expect(confirmProposal(first[0].id, 'Asia/Shanghai', database)).rejects.toBeInstanceOf(ProposalStateError);
  });

  it('同组步骤顺延作为一个草案确认，遇到外部冲突时整体不写入', async () => {
    const start = Date.now() + 3_600_000;
    for (let index = 0; index < 2; index += 1) {
      const taskId = `s${index}`;
      await database.tasks.add({ id: taskId, parentTaskId: 'parent', title: `步骤${index}`,
        notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 20,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      await database.calendarBlocks.add({ id: `b${index}`, taskId, title: `步骤${index}`,
        startAt: new Date(start + index * 20 * 60_000).toISOString(),
        endAt: new Date(start + (index + 1) * 20 * 60_000).toISOString(),
        timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    }
    const draft = await createShiftGroupProposal('b0', 10, database);
    expect((draft.payload as { moves: unknown[] }).moves).toHaveLength(2);
    const before = (await database.calendarBlocks.get('b0'))!.startAt;
    await database.calendarBlocks.add({ id: 'external', taskId: 'external', title: '会议',
      startAt: new Date(start + 45 * 60_000).toISOString(), endAt: new Date(start + 55 * 60_000).toISOString(),
      timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await expect(confirmProposal(draft.id, 'Asia/Shanghai', database)).rejects.toThrow('冲突');
    expect((await database.calendarBlocks.get('b0'))?.startAt).toBe(before);
    expect((await database.proposals.get(draft.id))?.status).toBe('pending');
  });

  it('确认顺延会保留同组步骤的相对间隔', async () => {
    const start = Date.now() + 3_600_000;
    for (let index = 0; index < 2; index += 1) {
      await database.tasks.add({ id: `task-${index}`, parentTaskId: 'group', title: `步骤${index}`,
        notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 20,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      await database.calendarBlocks.add({ id: `step-${index}`, taskId: `task-${index}`, title: `步骤${index}`,
        startAt: new Date(start + index * 25 * 60_000).toISOString(),
        endAt: new Date(start + (index * 25 + 20) * 60_000).toISOString(),
        timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    }
    const draft = await createShiftGroupProposal('step-0', 10, database);
    await confirmProposal(draft.id, 'Asia/Shanghai', database);
    const first = await database.calendarBlocks.get('step-0');
    const second = await database.calendarBlocks.get('step-1');
    expect(Date.parse(first!.startAt) - start).toBe(10 * 60_000);
    expect(Date.parse(second!.startAt) - Date.parse(first!.startAt)).toBe(25 * 60_000);
    expect((await database.executionRecords.toArray()).filter((item) => item.event === 'postponed')).toHaveLength(2);
  });

  it('提醒投递只登记一次', async () => {
    expect(await recordReminderOnce('reminder-1', database)).toBe(true);
    expect(await recordReminderOnce('reminder-1', database)).toBe(false);
  });

  it('长期错过按结束时间和任务时长判断，并保留原块创建小版本', async () => {
    const start = new Date(Date.now() - 4 * 60 * 60_000);
    const block = {
      id: 'stale-block', taskId: 'stale-task', title: '长期错过',
      startAt: start.toISOString(), endAt: new Date(start.getTime() + 60 * 60_000).toISOString(),
      timezone: 'Asia/Shanghai', status: 'missed' as const, reminderMinutesBefore: 10,
      createdAt: start.toISOString(), updatedAt: start.toISOString(),
    };
    await database.tasks.add({ id: 'stale-task', title: '长期错过', notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 60, createdAt: start.toISOString(), updatedAt: start.toISOString() });
    await database.calendarBlocks.add(block);
    expect(isStaleMissedBlock(block)).toBe(true);
    const recovery = await recoverMissedBlock(block.id, 10, 'Asia/Shanghai', database);
    expect(recovery.rescheduledFromBlockId).toBe(block.id);
    expect((await database.calendarBlocks.get(block.id))?.status).toBe('missed');
    expect(await database.calendarBlocks.count()).toBe(2);
  });
  it('确认创建草案后原子写入任务与时间块，且不可重复确认', async () => {
    const start = new Date(Date.now() + 3_600_000);
    const end = new Date(start.getTime() + 1_800_000);
    await database.proposals.add({
      id: 'p1', messageId: 'm1', kind: 'create_schedule', status: 'pending',
      payload: { kind: 'create_schedule', title: '学习 AIGC', start_at: start.toISOString(), end_at: end.toISOString(), estimated_minutes: 30, priority: 'medium' },
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    await confirmProposal('p1', 'Asia/Shanghai', database);
    expect(await database.tasks.count()).toBe(1);
    expect(await database.calendarBlocks.count()).toBe(1);
    expect((await database.proposals.get('p1'))?.status).toBe('confirmed');
    await expect(confirmProposal('p1', 'Asia/Shanghai', database)).rejects.toBeInstanceOf(ProposalStateError);
  });

  it('可编辑拆分草案并在一个事务中创建父任务和连续子步骤', async () => {
    const start = new Date(Date.now() + 3_600_000);
    await database.proposals.add({
      id: 'breakdown-1', messageId: 'm1', kind: 'breakdown', status: 'pending',
      payload: {
        kind: 'breakdown', title: '准备汇报', start_at: start.toISOString(), priority: 'medium',
        rationale: '拆小一点', steps: [
          { title: '收集资料', estimated_minutes: 30 },
          { title: '整理结构', estimated_minutes: 45 },
          { title: '检查初稿', estimated_minutes: 25 },
        ],
      },
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const edited: BreakdownProposalPayload = {
      kind: 'breakdown', title: '准备项目汇报', start_at: start.toISOString(), priority: 'high',
      rationale: '用户已编辑', steps: [
        { title: '收集资料', estimated_minutes: 25 },
        { title: '整理并检查', estimated_minutes: 40 },
      ],
    };
    await updateBreakdownProposal('breakdown-1', edited, database);
    const result = await confirmProposal('breakdown-1', 'Asia/Shanghai', database);
    expect(result).toEqual({ kind: 'breakdown', createdTaskCount: 2 });
    expect(await database.calendarBlocks.count()).toBe(2);
    expect(await database.tasks.count()).toBe(3);
    expect((await database.tasks.toArray()).filter((task) => task.parentTaskId)).toHaveLength(2);
    expect((await database.proposals.get('breakdown-1'))?.status).toBe('confirmed');
  });

  it('只安排第一步时不会写入其余步骤，重复确认仍被拒绝', async () => {
    const start = new Date(Date.now() + 3_600_000);
    await database.proposals.add({
      id: 'breakdown-first', messageId: 'm1', kind: 'breakdown', status: 'pending',
      payload: {
        kind: 'breakdown', title: '学习主题', start_at: start.toISOString(), priority: 'medium',
        rationale: '拆分', steps: [{ title: '打开资料', estimated_minutes: 10 }, { title: '阅读', estimated_minutes: 30 }],
      },
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await confirmProposal('breakdown-first', 'Asia/Shanghai', database, 'first');
    expect(await database.calendarBlocks.count()).toBe(1);
    await expect(confirmProposal('breakdown-first', 'Asia/Shanghai', database)).rejects.toBeInstanceOf(ProposalStateError);
  });

  it('过期拆分草案不能被编辑或确认', async () => {
    const payload: BreakdownProposalPayload = {
      kind: 'breakdown', title: '过期草案', start_at: new Date(Date.now() + 3_600_000).toISOString(), priority: 'medium',
      rationale: '过期', steps: [{ title: '第一步', estimated_minutes: 10 }, { title: '第二步', estimated_minutes: 10 }],
    };
    await database.proposals.add({
      id: 'expired-breakdown', messageId: 'm1', kind: 'breakdown', status: 'pending', payload: payload as unknown as Record<string, unknown>,
      createdAt: new Date(Date.now() - 120_000).toISOString(), expiresAt: new Date(Date.now() - 1_000).toISOString(),
    });
    await expect(updateBreakdownProposal('expired-breakdown', payload, database)).rejects.toThrow('过期');
    expect((await database.proposals.get('expired-breakdown'))?.status).toBe('expired');
  });
});

describe('single task reminder', () => {
  it('saves per-block reminder time and validates the override', async () => {
    const now = new Date().toISOString();
    await database.calendarBlocks.add({
      id: 'reminder-block', taskId: 'reminder-task', title: '上学',
      startAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      endAt: new Date(Date.now() + 90 * 60_000).toISOString(),
      timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
      createdAt: now, updatedAt: now,
    });

    await updateBlockReminder('reminder-block', 20, database);
    expect((await database.calendarBlocks.get('reminder-block'))?.reminderOverrideMinutes).toBe(20);
    await expect(updateBlockReminder('reminder-block', 121, database)).rejects.toThrow('提醒时间无效');
    await updateBlockReminder('reminder-block', -1, database);
    expect((await database.calendarBlocks.get('reminder-block'))?.reminderOverrideMinutes).toBe(-1);
    await updateBlockReminder('reminder-block', undefined, database);
    expect((await database.calendarBlocks.get('reminder-block'))?.reminderOverrideMinutes).toBeUndefined();
  });
});

describe('manual offline flow', () => {
  it('手动安排先生成草案，确认后才写入日程', async () => {
    const start = new Date(Date.now() + 3_600_000);
    const draft = await createManualScheduleProposal('明天阅读', start, 30, 'Asia/Shanghai', false, database);
    expect(draft.kind).toBe('create_schedule');
    expect(await database.calendarBlocks.count()).toBe(0);
    await confirmProposal(draft.id, 'Asia/Shanghai', database);
    expect((await database.calendarBlocks.toCollection().first())?.title).toBe('明天阅读');
  });

  it('手动每日重复通过同一确认流程生成周期计划', async () => {
    const start = new Date(Date.now() + 86_400_000);
    const draft = await createManualScheduleProposal('每天活动', start, 25, 'Asia/Shanghai', true, database);
    expect(draft.kind).toBe('recurrence');
    expect(await database.recurrencePlans.count()).toBe(0);
    await confirmProposal(draft.id, 'Asia/Shanghai', database);
    expect(await database.recurrencePlans.count()).toBe(1);
    expect(await database.calendarBlocks.count()).toBeGreaterThan(0);
  });

  it('手动安排在已有日程冲突时不给出可确认草案', async () => {
    const start = new Date(Date.now() + 3_600_000);
    const first = await createManualScheduleProposal('已有事项', start, 30, 'Asia/Shanghai', false, database);
    await confirmProposal(first.id, 'Asia/Shanghai', database);
    await expect(createManualScheduleProposal('冲突事项', start, 30, 'Asia/Shanghai', false, database)).rejects.toThrow('冲突');
    expect(await database.proposals.count()).toBe(1);
  });

  it('无需 AI 即可创建、开始、完成并留下不可变事件', async () => {
    await quickAddToday('先做 25 分钟', 'Asia/Shanghai', database);
    const block = await database.calendarBlocks.toCollection().first();
    expect(block).toBeDefined();
    await startBlock(block!.id, database);
    await completeBlock(block!.id, database);
    expect((await database.tasks.toCollection().first())?.status).toBe('completed');
    expect((await database.executionRecords.orderBy('occurredAt').toArray()).map((row) => row.event)).toEqual(['started', 'completed']);
  });

  it('导出和导入可完整往返', async () => {
    await quickAddToday('备份测试', 'Asia/Shanghai', database);
    const backup = await exportData(database);
    const target = new AliceDatabase(`alice-import-${crypto.randomUUID()}`);
    try {
      await importData(backup, target);
      expect((await target.tasks.toCollection().first())?.title).toBe('备份测试');
      expect(await target.preferences.get('default')).toBeDefined();
    } finally {
      await target.delete();
    }
  });

  it('快速加入每天重复时预先生成后续安排，不依赖今天完成', async () => {
    const nextStartAt = new Date(Date.now() + 86_400_000).toISOString();
    await quickAddToday(
      '每日整理',
      'Asia/Shanghai',
      database,
      { frequency: 'daily', interval: 1, nextStartAt },
    );
    const blocks = await database.calendarBlocks.toArray();
    expect(blocks.length).toBeGreaterThan(2);
    expect(await database.recurrencePlans.count()).toBe(1);
    const current = blocks.find((block) => block.occurrenceKey?.includes(':manual:'));
    await completeBlock(current!.id, database);
    expect(await database.calendarBlocks.count()).toBe(blocks.length);
    expect((await database.tasks.toArray()).some((task) => task.status === 'planned')).toBe(true);
    expect((await database.executionRecords.toArray()).some((record) => record.event === 'completed')).toBe(true);
  });

  it('错过事项可以被标记并重新安排', async () => {
    await quickAddToday('错过的计划', 'Asia/Shanghai', database);
    const block = await database.calendarBlocks.toCollection().first();
    const pastStart = new Date(Date.now() - 3_600_000);
    await database.calendarBlocks.update(block!.id, {
      startAt: pastStart.toISOString(),
      endAt: new Date(pastStart.getTime() + 1_500_000).toISOString(),
    });
    const missed = await markMissedBlocks(new Date(), database);
    expect(missed[0].status).toBe('missed');
    await rescheduleMissedBlock(block!.id, 10, 'Asia/Shanghai', database);
    expect((await database.calendarBlocks.get(block!.id))?.status).toBe('missed');
    const recovery = (await database.calendarBlocks.toArray()).find((item) => item.rescheduledFromBlockId === block!.id);
    expect(recovery?.status).toBe('planned');
    expect(new Date(recovery!.startAt).getTime()).toBeGreaterThan(Date.now());
  });
});
