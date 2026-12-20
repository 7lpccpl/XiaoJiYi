import type { RecurrenceProposalPayload, RecurrenceRuleDraft } from './types';

export interface RecurrenceOccurrence {
  key: string;
  title: string;
  periodName: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
}

const DAY_MS = 86_400_000;

function dateNumber(value: string): number {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed) ||
      new Date(parsed).toISOString().slice(0, 10) !== value) {
    throw new Error('日期无效，请使用真实的年月日。');
  }
  return parsed;
}

export function addCalendarDays(value: string, days: number): string {
  return new Date(dateNumber(value) + days * DAY_MS).toISOString().slice(0, 10);
}

export function dateInTimezone(now: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const field = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${field('year')}-${field('month')}-${field('day')}`;
}

function localParts(instant: Date, timezone: string): number[] {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const field = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return [field('year'), field('month'), field('day'), field('hour'), field('minute')];
}

export function localDateTimeToIso(date: string, time: string, timezone: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const [y, m, d, h, min] = localParts(new Date(guess), timezone);
    const delta = target - Date.UTC(y, m - 1, d, h, min);
    if (!delta) return new Date(guess).toISOString();
    guess += delta;
  }
  throw new Error(`${date} ${time} 在当前时区不存在，请调整时间。`);
}

function occursOn(rule: RecurrenceRuleDraft, day: string, anchor: string): boolean {
  const dayIndex = Math.round((dateNumber(day) - dateNumber(anchor)) / DAY_MS);
  const interval = rule.interval;
  if (rule.frequency === 'daily' || rule.frequency === 'interval') return dayIndex % interval === 0;
  if (rule.frequency === 'weekly') {
    const weekday = ((new Date(dateNumber(day)).getUTCDay() + 6) % 7) + 1;
    const anchorWeekday = ((new Date(dateNumber(anchor)).getUTCDay() + 6) % 7) + 1;
    const weekIndex = Math.floor((dayIndex + anchorWeekday - 1) / 7);
    return weekIndex % interval === 0 && rule.weekdays.includes(weekday);
  }
  const [year, month, date] = day.split('-').map(Number);
  const [anchorYear, anchorMonth] = anchor.split('-').map(Number);
  return ((year - anchorYear) * 12 + month - anchorMonth) % interval === 0 && rule.month_days.includes(date);
}

export function validateRecurrenceProposal(payload: RecurrenceProposalPayload): void {
  if (payload.kind !== 'recurrence' || !payload.title?.trim() || payload.title.length > 200 ||
      !Array.isArray(payload.periods) || payload.periods.length < 1 || payload.periods.length > 6) {
    throw new Error('周期草案缺少标题或日期段。');
  }
  for (const [periodIndex, period] of payload.periods.entries()) {
    const start = dateNumber(period.start_date);
    if (!period.name?.trim() || period.name.length > 100 ||
        (period.end_date && dateNumber(period.end_date) < start) ||
        !Array.isArray(period.rules) || period.rules.length < 1 || period.rules.length > 8) {
      throw new Error(`日期段 ${periodIndex + 1}：请检查名称、起止日期和重复内容。`);
    }
    for (const [ruleIndex, rule] of period.rules.entries()) {
      const location = `日期段 ${periodIndex + 1} · 重复内容 ${ruleIndex + 1}`;
      if (!rule.title?.trim() || rule.title.length > 200) throw new Error(`${location}：请填写任务名称。`);
      if (!['daily', 'weekly', 'interval', 'monthly'].includes(rule.frequency)) throw new Error(`${location}：请选择重复方式。`);
      if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 30) throw new Error(`${location}：间隔须为 1–30。`);
      if (!Array.isArray(rule.weekdays) || rule.weekdays.some((day) => !Number.isInteger(day) || day < 1 || day > 7)) throw new Error(`${location}：星期须在周一至周日之间。`);
      if (!Array.isArray(rule.month_days) || rule.month_days.some((day) => !Number.isInteger(day) || day < 1 || day > 31)) throw new Error(`${location}：每月日期须为 1–31。`);
      if (rule.frequency === 'weekly' && rule.weekdays.length === 0) throw new Error(`${location}：请至少选择一个星期。`);
      if (rule.frequency === 'monthly' && rule.month_days.length === 0) throw new Error(`${location}：请填写每月日期。`);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.start_time)) throw new Error(`${location}：请填写有效的开始钟点。`);
      if (!Number.isInteger(rule.duration_minutes) || rule.duration_minutes < 5 || rule.duration_minutes > 1440) throw new Error(`${location}：时长须为 5–1440 分钟。`);
      if (!['user', 'suggested'].includes(rule.time_source)) throw new Error(`${location}：时间来源无效，请重新选择钟点。`);
    }
  }
}

export function expandRecurrencePlan(
  payload: RecurrenceProposalPayload,
  timezone: string,
  planId: string,
  fromDate: string,
  toDate: string,
): RecurrenceOccurrence[] {
  validateRecurrenceProposal(payload);
  const from = dateNumber(fromDate);
  const to = dateNumber(toDate);
  if (to < from || to - from > 45 * DAY_MS) throw new Error('一次最多预览或生成未来 45 天。');
  const occurrences: RecurrenceOccurrence[] = [];
  for (const [periodIndex, period] of payload.periods.entries()) {
    const first = Math.max(from, dateNumber(period.start_date));
    const last = Math.min(to, period.end_date ? dateNumber(period.end_date) : to);
    for (let cursor = first; cursor <= last; cursor += DAY_MS) {
      const day = new Date(cursor).toISOString().slice(0, 10);
      for (const [ruleIndex, rule] of period.rules.entries()) {
        if (!occursOn(rule, day, period.start_date)) continue;
        let startAt: string;
        try {
          startAt = localDateTimeToIso(day, rule.start_time, timezone);
        } catch (error) {
          if (error instanceof Error && error.message.includes('在当前时区不存在')) continue;
          throw error;
        }
        occurrences.push({
          key: `${planId}:${periodIndex}:${ruleIndex}:${day}`,
          title: rule.title.trim(), periodName: period.name,
          startAt,
          endAt: new Date(Date.parse(startAt) + rule.duration_minutes * 60_000).toISOString(),
          durationMinutes: rule.duration_minutes,
        });
        if (occurrences.length > 1000) throw new Error('这张草案生成的安排太多，请缩小日期段。');
      }
    }
  }
  return occurrences.sort((a, b) => a.startAt.localeCompare(b.startAt));
}
