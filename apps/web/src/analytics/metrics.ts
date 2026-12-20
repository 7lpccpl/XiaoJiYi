import type { CalendarBlock, ExecutionRecord, Task } from '../domain/types';
import { format, startOfDay, subDays } from 'date-fns';

export interface ExecutionMetrics {
  planned: number;
  completed: number;
  completionRate: number;
  started: number;
  onTimeStarts: number;
  onTimeStartRate: number;
  averageStartDelayMinutes: number;
  postponed: number;
  averageEstimateErrorMinutes: number;
  missed: number;
}

export interface DailyTrend {
  date: string;
  label: string;
  planned: number;
  completed: number;
  postponed: number;
}

export interface WeeklyTrend {
  days: DailyTrend[];
  completionRate: number;
  previousCompletionRate: number;
}

export interface LocalObservation {
  title: string;
  detail: string;
  evidence: string;
}

export function deriveLocalObservation(metrics: ExecutionMetrics): LocalObservation {
  const evidenceCount = metrics.completed + metrics.postponed + metrics.missed + metrics.started;
  if (evidenceCount === 0) {
    return {
      title: '先积累一些真实记录。',
      detail: '等有已完成或已明确错过的结果，再一起根据真实记录慢慢看。',
      evidence: '当前没有已完成或已明确错过的任务记录。',
    };
  }
  if (metrics.missed > 0 && metrics.completed > 0) {
    return {
      title: '有完成，也有没赶上的安排。',
      detail: '先看见已经做到的部分，再一起了解错过的任务当时遇到了什么。',
      evidence: `最近记录中完成 ${metrics.completed} 项，错过 ${metrics.missed} 项。`,
    };
  }
  if (metrics.missed > 0) {
    return {
      title: '有安排没赶上，先不急着评价自己。',
      detail: '记录只告诉我们它错过了；原因可能是时间、任务大小，也可能有别的事，需要你来补充。',
      evidence: `最近记录中错过 ${metrics.missed} 项。`,
    };
  }
  if (metrics.postponed >= 2 && metrics.postponed > metrics.completed) {
    return {
      title: '启动成本可能比任务本身更值得关注。',
      detail: '下次可以先安排一个10分钟版本，而不是再次整体后移。',
      evidence: `已记录 ${metrics.postponed} 次推迟，完成 ${metrics.completed} 个时间块。`,
    };
  }
  if (metrics.started >= 3 && metrics.averageStartDelayMinutes >= 10) {
    return {
      title: '开始时间可能需要留出更多缓冲。',
      detail: '可以把计划开始时间提前一点，或把第一步缩短到10分钟。',
      evidence: `已记录 ${metrics.started} 次开始，平均开始延迟 ${Math.round(metrics.averageStartDelayMinutes)} 分钟。`,
    };
  }
  if (metrics.completed >= 3 && metrics.completionRate >= 0.6) {
    return {
      title: '当前计划正在形成可执行节奏。',
      detail: '继续记录真实开始时间；数据积累后可进一步调整合适的时长。',
      evidence: `已完成 ${metrics.completed}/${metrics.planned} 个时间块。`,
    };
  }
  return {
    title: '记录正在积累，还不急着下结论。',
    detail: '继续完成或调整几个时间块后，再观察是否存在稳定模式。',
    evidence: `当前已有 ${evidenceCount} 条执行信号：完成 ${metrics.completed}、推迟 ${metrics.postponed}、错过 ${metrics.missed}、开始 ${metrics.started}。`,
  };
}

export function calculateMetrics(
  tasks: Task[],
  blocks: CalendarBlock[],
  records: ExecutionRecord[],
): ExecutionMetrics {
  const relevantBlocks = blocks.filter((block) => block.status !== 'cancelled');
  const completed = relevantBlocks.filter((block) => block.status === 'completed').length;
  const startedRecords = records.filter((record) => record.event === 'started');
  const delays = startedRecords.map((record) => Number(record.metadata?.startDelayMinutes ?? 0));
  const onTimeStarts = delays.filter((delay) => delay <= 5).length;
  const completedRecords = records.filter((record) => record.event === 'completed');
  const errors = completedRecords.map((record) => {
    const task = tasks.find((item) => item.id === record.taskId);
    return Math.abs(Number(record.metadata?.actualMinutes ?? 0) - (task?.estimatedMinutes ?? 0));
  });
  return {
    planned: relevantBlocks.length,
    completed,
    completionRate: relevantBlocks.length ? completed / relevantBlocks.length : 0,
    started: startedRecords.length,
    onTimeStarts,
    onTimeStartRate: delays.length ? onTimeStarts / delays.length : 0,
    averageStartDelayMinutes: delays.length
      ? delays.reduce((sum, value) => sum + value, 0) / delays.length
      : 0,
    postponed: records.filter((record) => record.event === 'postponed').length,
    averageEstimateErrorMinutes: errors.length
      ? errors.reduce((sum, value) => sum + value, 0) / errors.length
      : 0,
    missed: relevantBlocks.filter((block) => block.status === 'missed').length,
  };
}

export function calculateWeeklyTrend(
  blocks: CalendarBlock[],
  records: ExecutionRecord[],
  now = new Date(),
): WeeklyTrend {
  const dayKey = (value: Date) => format(value, 'yyyy-MM-dd');
  const currentStart = startOfDay(subDays(now, 6));
  const previousStart = startOfDay(subDays(now, 13));
  const previousEnd = startOfDay(subDays(now, 7));
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = startOfDay(subDays(now, 6 - index));
    const key = dayKey(date);
    const dayBlocks = blocks.filter(
      (block) => block.status !== 'cancelled' && dayKey(new Date(block.startAt)) === key,
    );
    return {
      date: key,
      label: format(date, 'EEEEE'),
      planned: dayBlocks.length,
      completed: dayBlocks.filter((block) => block.status === 'completed').length,
      postponed: records.filter(
        (record) => record.event === 'postponed' && dayKey(new Date(record.occurredAt)) === key,
      ).length,
    };
  });
  const currentBlocks = blocks.filter((block) => {
    const start = new Date(block.startAt);
    return block.status !== 'cancelled' && start >= currentStart && start <= now;
  });
  const previousBlocks = blocks.filter((block) => {
    const start = new Date(block.startAt);
    return block.status !== 'cancelled' && start >= previousStart && start < previousEnd;
  });
  const rate = (values: CalendarBlock[]) =>
    values.length ? values.filter((block) => block.status === 'completed').length / values.length : 0;
  return {
    days,
    completionRate: rate(currentBlocks),
    previousCompletionRate: rate(previousBlocks),
  };
}
