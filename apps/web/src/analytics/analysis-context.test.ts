import { describe, expect, it } from 'vitest';

import type { CalendarBlock, ExecutionRecord, Task } from '../domain/types';
import { buildAnalysisContext } from './analysis-context';

const now = new Date('2026-10-18T12:00:00.000Z');
const timestamp = '2026-10-17T12:00:00.000Z';
const plannedEnd = '2026-10-17T12:30:00.000Z';
const actualStart = '2026-10-17T12:12:00.000Z';
const actualEnd = '2026-10-17T12:57:00.000Z';

describe('buildAnalysisContext', () => {
  it('只汇总已完成与已错过，排除未开始、进行中和未来任务', () => {
    const tasks: Task[] = [
      { id: 'a', title: '阅读', notes: '核对错因', status: 'completed', priority: 'medium', estimatedMinutes: 30, createdAt: timestamp, updatedAt: timestamp },
      { id: 'b', title: '锻炼', notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 60, createdAt: timestamp, updatedAt: timestamp },
      { id: 'c', title: '未开始写作', notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 25, createdAt: timestamp, updatedAt: timestamp },
      { id: 'd', title: '待安排复盘', notes: '', status: 'planned', priority: 'medium', estimatedMinutes: 20, createdAt: timestamp, updatedAt: timestamp },
      { id: 'e', title: '进行中整理', notes: '', status: 'in_progress', priority: 'medium', estimatedMinutes: 20, createdAt: timestamp, updatedAt: timestamp },
    ];
    const blocks: CalendarBlock[] = [
      { id: 'one', taskId: 'a', title: '阅读', status: 'completed', startAt: timestamp, endAt: plannedEnd, timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp },
      { id: 'two', taskId: 'b', title: '锻炼', status: 'missed', startAt: timestamp, endAt: plannedEnd, timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp },
      { id: 'three', taskId: 'c', title: '未开始写作', status: 'planned', startAt: timestamp, endAt: plannedEnd, timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp },
      { id: 'four', taskId: 'e', title: '进行中整理', status: 'in_progress', startAt: timestamp, endAt: plannedEnd, timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp },
      { id: 'future', taskId: 'b', title: '未来锻炼', status: 'planned', startAt: '2026-10-19T12:00:00.000Z', endAt: '2026-10-19T13:00:00.000Z', timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp },
    ];
    const records: ExecutionRecord[] = [
      { id: 'one-start', taskId: 'a', blockId: 'one', event: 'started', occurredAt: actualStart, metadata: { startDelayMinutes: 12 } },
      { id: 'one-end', taskId: 'a', blockId: 'one', event: 'completed', occurredAt: actualEnd, metadata: { actualMinutes: 45 } },
      { id: 'two-delay', taskId: 'b', blockId: 'two', event: 'postponed', occurredAt: timestamp },
    ];
    expect(buildAnalysisContext(tasks, blocks, records, now)).toEqual([
      { title: '阅读', status: 'completed', scheduled_at: timestamp, scheduled_end_at: plannedEnd, started_at: actualStart, completed_at: actualEnd, estimated_minutes: 30, actual_minutes: 45, start_delay_minutes: 12, start_offset_minutes: 12, completion_offset_minutes: 27, postponed_count: 0, note: '核对错因' },
      { title: '锻炼', status: 'missed', scheduled_at: timestamp, scheduled_end_at: plannedEnd, started_at: undefined, completed_at: undefined, estimated_minutes: 60, actual_minutes: undefined, start_delay_minutes: undefined, start_offset_minutes: undefined, completion_offset_minutes: undefined, postponed_count: 1, note: undefined },
    ]);
  });

  it('保留提前开始的负偏差，而不是把它丢弃', () => {
    const task: Task = { id: 'early', title: '提前开始', notes: '', status: 'completed', priority: 'low', estimatedMinutes: 20, createdAt: timestamp, updatedAt: timestamp };
    const block: CalendarBlock = { id: 'early-block', taskId: task.id, title: task.title, status: 'completed', startAt: timestamp, endAt: plannedEnd, timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: timestamp };
    const records: ExecutionRecord[] = [{ id: 'early-start', taskId: task.id, blockId: block.id, event: 'started', occurredAt: '2026-10-17T11:50:00.000Z', metadata: { startDelayMinutes: -10 } }];
    expect(buildAnalysisContext([task], [block], records, now)[0]).toMatchObject({ start_offset_minutes: -10, start_delay_minutes: undefined });
  });

  it('提前完成仍按实际完成时间纳入分析，而非按未来的计划开始时间排除', () => {
    const scheduled = '2026-10-19T12:00:00.000Z';
    const finished = '2026-10-18T11:30:00.000Z';
    const task: Task = { id: 'ahead', title: '提前做完', notes: '', status: 'completed', priority: 'low', estimatedMinutes: 20, createdAt: timestamp, updatedAt: finished };
    const block: CalendarBlock = { id: 'ahead-block', taskId: task.id, title: task.title, status: 'completed', startAt: scheduled, endAt: '2026-10-19T12:20:00.000Z', timezone: 'Asia/Shanghai', reminderMinutesBefore: 10, createdAt: timestamp, updatedAt: finished };
    const records: ExecutionRecord[] = [{ id: 'ahead-done', taskId: task.id, blockId: block.id, event: 'completed', occurredAt: finished, metadata: { actualMinutes: 20 } }];
    expect(buildAnalysisContext([task], [block], records, now)).toEqual([
      expect.objectContaining({ title: '提前做完', status: 'completed', completed_at: finished }),
    ]);
  });
});
