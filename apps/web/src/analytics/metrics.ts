import type { CalendarBlock, ExecutionRecord, Task } from '../domain/types';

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
}

export function calculateMetrics(
  tasks: Task[],
  blocks: CalendarBlock[],
  records: ExecutionRecord[],
): ExecutionMetrics {
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const startedRecords = records.filter((record) => record.event === 'started');
  const delays = startedRecords.map((record) => Number(record.metadata?.startDelayMinutes ?? 0));
  const onTimeStarts = delays.filter((delay) => delay <= 5).length;
  const completedRecords = records.filter((record) => record.event === 'completed');
  const errors = completedRecords.map((record) => {
    const task = tasks.find((item) => item.id === record.taskId);
    return Math.abs(Number(record.metadata?.actualMinutes ?? 0) - (task?.estimatedMinutes ?? 0));
  });
  const relevantBlocks = blocks.filter((block) => block.status !== 'cancelled');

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
  };
}

