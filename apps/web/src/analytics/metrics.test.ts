import { describe, expect, it } from 'vitest';

import type { CalendarBlock, ExecutionRecord, Task } from '../domain/types';
import { calculateMetrics } from './metrics';

const timestamp = '2026-07-17T02:00:00.000Z';
const tasks: Task[] = [
  { id: 't1', title: '学习', notes: '', status: 'completed', priority: 'medium', estimatedMinutes: 30, createdAt: timestamp, updatedAt: timestamp },
  { id: 't2', title: '写作', notes: '', status: 'planned', priority: 'high', estimatedMinutes: 60, createdAt: timestamp, updatedAt: timestamp },
];
const blocks: CalendarBlock[] = tasks.map((task, index) => ({
  id: `b${index + 1}`, taskId: task.id, title: task.title, startAt: timestamp,
  endAt: '2026-07-17T03:00:00.000Z', timezone: 'Asia/Shanghai',
  status: index === 0 ? 'completed' : 'planned', reminderMinutesBefore: 10,
  createdAt: timestamp, updatedAt: timestamp,
}));
const records: ExecutionRecord[] = [
  { id: 'r1', taskId: 't1', blockId: 'b1', event: 'started', occurredAt: timestamp, metadata: { startDelayMinutes: 4 } },
  { id: 'r2', taskId: 't1', blockId: 'b1', event: 'completed', occurredAt: timestamp, metadata: { actualMinutes: 40 } },
  { id: 'r3', taskId: 't2', blockId: 'b2', event: 'postponed', occurredAt: timestamp, metadata: { minutes: 10 } },
];

describe('calculateMetrics', () => {
  it('只依据本地执行记录计算指标', () => {
    expect(calculateMetrics(tasks, blocks, records)).toEqual({
      planned: 2,
      completed: 1,
      completionRate: 0.5,
      started: 1,
      onTimeStarts: 1,
      onTimeStartRate: 1,
      averageStartDelayMinutes: 4,
      postponed: 1,
      averageEstimateErrorMinutes: 10,
    });
  });
});
