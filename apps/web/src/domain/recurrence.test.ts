import { describe, expect, it } from 'vitest';

import type { RecurrenceProposalPayload, RecurrenceRuleDraft } from './types';
import { expandRecurrencePlan, localDateTimeToIso, validateRecurrenceProposal } from './recurrence';

const rule = (changes: Partial<RecurrenceRuleDraft> = {}): RecurrenceRuleDraft => ({
  title: '健身', frequency: 'daily', interval: 1, weekdays: [], month_days: [],
  start_time: '18:00', duration_minutes: 30, time_source: 'suggested', ...changes,
});
const plan = (rules: RecurrenceRuleDraft[], start = '2026-10-14', end: string | null = '2026-10-31'): RecurrenceProposalPayload => ({
  kind: 'recurrence', title: '周期计划', rationale: '测试',
  periods: [{ name: '日常', start_date: start, end_date: end, rules }],
});

describe('本地周期规则展开', () => {
  it('每天与每隔两天按起点生成，键值稳定', () => {
    const daily = expandRecurrencePlan(plan([rule()]), 'Asia/Shanghai', 'a', '2026-10-14', '2026-10-18');
    expect(daily).toHaveLength(5);
    expect(daily[0].key).toBe('a:0:0:2026-10-14');
    const interval = expandRecurrencePlan(plan([rule({ frequency: 'interval', interval: 2 })]), 'Asia/Shanghai', 'a', '2026-10-14', '2026-10-18');
    expect(interval.map((item) => item.key.slice(-10))).toEqual(['2026-10-14', '2026-10-16', '2026-10-18']);
  });

  it('指定星期和每月日期都按本地日历生成', () => {
    const weekly = expandRecurrencePlan(plan([rule({ frequency: 'weekly', weekdays: [2, 4] })]), 'Asia/Shanghai', 'b', '2026-10-14', '2026-10-21');
    expect(weekly.map((item) => item.key.slice(-10))).toEqual(['2026-10-15', '2026-10-20']);
    const monthly = expandRecurrencePlan(plan([rule({ frequency: 'monthly', month_days: [31] })], '2026-10-01', null), 'Asia/Shanghai', 'c', '2026-10-01', '2026-11-14');
    expect(monthly.map((item) => item.key.slice(-10))).toEqual(['2026-10-31']);
  });

  it('多日期段复用相同规则结构', () => {
    const draft: RecurrenceProposalPayload = {
      ...plan([rule()]), periods: [
        { name: '基础', start_date: '2026-10-14', end_date: '2026-10-15', rules: [rule({ title: '词汇' })] },
        { name: '真题', start_date: '2026-10-16', end_date: '2026-10-17', rules: [rule({ title: '阅读' })] },
      ],
    };
    const items = expandRecurrencePlan(draft, 'Asia/Shanghai', 'd', '2026-10-14', '2026-10-17');
    expect(items.map((item) => item.title)).toEqual(['词汇', '词汇', '阅读', '阅读']);
  });

  it('按时区换算，夏令时不存在的本地钟点被拒绝', () => {
    expect(localDateTimeToIso('2026-10-14', '18:00', 'Asia/Shanghai')).toBe('2026-10-14T10:00:00.000Z');
    expect(() => localDateTimeToIso('2026-03-08', '02:30', 'America/New_York')).toThrow('不存在');
  });

  it('指出缺少星期的具体规则，补齐后可以生成安排', () => {
    const incomplete = plan([rule({ frequency: 'weekly', weekdays: [] })]);
    expect(() => validateRecurrenceProposal(incomplete)).toThrow('日期段 1 · 重复内容 1：请至少选择一个星期');
    incomplete.periods[0].rules[0].weekdays = [3];
    expect(expandRecurrencePlan(incomplete, 'Asia/Shanghai', 'e', '2026-10-14', '2026-10-21')).toHaveLength(2);
  });
});
