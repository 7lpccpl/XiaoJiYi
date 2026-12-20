import { describe, expect, it } from 'vitest';

import type { CalendarBlock } from '../domain/types';
import { buildNativeReminders, reminderCopy } from './native-reminders';

const block: CalendarBlock = {
  id: 'school', taskId: 'school', title: '上学',
  startAt: '2026-10-28T08:00:00+08:00', endAt: '2026-10-28T09:00:00+08:00',
  timezone: 'Asia/Shanghai', status: 'planned', reminderMinutesBefore: 10,
  createdAt: '2026-10-27T00:00:00Z', updatedAt: '2026-10-27T00:00:00Z',
};

describe('安卓提醒文案', () => {
  it('大肥鱼会使用亲近而明确的提醒语气', () => {
    const copy = reminderCopy(block, 'whale_girl', 10);
    expect(copy.title).toBe('大肥鱼提醒你');
    expect(copy.body).toContain('主人');
    expect(copy.body).toContain('上学');
    expect(copy.body).toContain('陪你一起加油');
  });

  it('Alice提醒保留任务名称并说明提前量', () => {
    const copy = reminderCopy(block, 'alice', 5);
    expect(copy.body).toContain('上学');
    expect(copy.body).toContain('提前 5 分钟');
  });
});

describe('安卓提醒调度', () => {
  function futureBlock(id: string, startAt: number, reminderOverrideMinutes?: number): CalendarBlock {
    return {
      id, taskId: id, title: id, startAt: new Date(startAt).toISOString(),
      endAt: new Date(startAt + 30 * 60_000).toISOString(), timezone: 'Asia/Shanghai',
      status: 'planned', reminderMinutesBefore: 10, reminderOverrideMinutes,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
  }

  it('按全局默认和单项覆盖安排提醒，并过滤关闭和非待办事项', () => {
    const now = Date.now();
    const onTime = futureBlock('准时', now + 2 * 60 * 60_000, 0);
    const disabled = futureBlock('关闭', now + 3 * 60 * 60_000, -1);
    const followsDefault = futureBlock('默认', now + 4 * 60 * 60_000);
    const completed = { ...futureBlock('已完成', now + 4 * 60 * 60_000), status: 'completed' as const };
    const reminders = buildNativeReminders([onTime, disabled, followsDefault, completed], 'alice', 30, now);

    expect(reminders).toHaveLength(2);
    expect(reminders.find((item) => item.id.includes('准时'))?.atMillis).toBe(Date.parse(onTime.startAt));
    expect(reminders.find((item) => item.id.includes('默认'))?.atMillis).toBe(Date.parse(followsDefault.startAt) - 30 * 60_000);
  });

  it('提醒时刻已过但任务尚未开始时，安排立即补发而不是丢弃', () => {
    const now = Date.now();
    const block = futureBlock('临近任务', now + 5 * 60_000, 10);
    const reminders = buildNativeReminders([block], 'alice', 10, now);

    expect(reminders).toHaveLength(1);
    expect(reminders[0].atMillis).toBeGreaterThanOrEqual(now + 1000);
    expect(reminders[0].atMillis).toBeLessThan(Date.parse(block.startAt));
  });
});
