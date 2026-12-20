import type { CalendarBlock, ExecutionRecord, Task } from '../domain/types';

export interface AnalysisTaskContext {
  title: string;
  status: 'completed' | 'missed';
  scheduled_at?: string;
  scheduled_end_at?: string;
  started_at?: string;
  completed_at?: string;
  estimated_minutes?: number;
  actual_minutes?: number;
  start_delay_minutes?: number;
  start_offset_minutes?: number;
  completion_offset_minutes?: number;
  postponed_count: number;
  note?: string;
}

export function buildAnalysisContext(
  tasks: Task[], blocks: CalendarBlock[], records: ExecutionRecord[], now = new Date(),
): AnalysisTaskContext[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const recordsByBlock = new Map<string, ExecutionRecord[]>();
  for (const record of records) {
    const list = recordsByBlock.get(record.blockId) ?? [];
    list.push(record);
    recordsByBlock.set(record.blockId, list);
  }
  const start = now.getTime() - 14 * 86_400_000;
  const relevant = blocks
    .filter((block) => {
      if (block.status !== 'completed' && block.status !== 'missed') return false;
      const latestCompletion = (recordsByBlock.get(block.id) ?? [])
        .filter((record) => record.event === 'completed')
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];
      const relevantAt = block.status === 'completed'
        ? latestCompletion?.occurredAt ?? block.updatedAt
        : block.startAt;
      const timestamp = new Date(relevantAt).getTime();
      return timestamp >= start && timestamp <= now.getTime();
    })
    .sort((a, b) => b.startAt.localeCompare(a.startAt))
    .slice(0, 35)
    .map((block): AnalysisTaskContext => {
      const task = taskById.get(block.taskId);
      const events = [...(recordsByBlock.get(block.id) ?? [])]
        .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
      const completed = [...events].reverse().find((event) => event.event === 'completed');
      const started = [...events].reverse().find((event) => event.event === 'started');
      const actual = Number(completed?.metadata?.actualMinutes);
      const startOffset = started
        ? Math.round((new Date(started.occurredAt).getTime() - new Date(block.startAt).getTime()) / 60_000)
        : undefined;
      const completionOffset = completed
        ? Math.round((new Date(completed.occurredAt).getTime() - new Date(block.endAt).getTime()) / 60_000)
        : undefined;
      const boundedOffset = (value: number | undefined) => value !== undefined && Number.isFinite(value)
        ? Math.max(-10080, Math.min(10080, value)) : undefined;
      return {
        title: block.title.slice(0, 200),
        status: block.status as AnalysisTaskContext['status'],
        scheduled_at: block.startAt,
        scheduled_end_at: block.endAt,
        started_at: started?.occurredAt,
        completed_at: completed?.occurredAt,
        estimated_minutes: task?.estimatedMinutes && task.estimatedMinutes <= 1440 ? task.estimatedMinutes : undefined,
        actual_minutes: Number.isFinite(actual) && actual > 0 ? Math.min(1440, Math.round(actual)) : undefined,
        start_delay_minutes: startOffset !== undefined && startOffset >= 0 ? Math.min(1440, startOffset) : undefined,
        start_offset_minutes: boundedOffset(startOffset),
        completion_offset_minutes: boundedOffset(completionOffset),
        postponed_count: Math.min(100, events.filter((event) => event.event === 'postponed').length),
        note: task?.notes?.trim().slice(0, 300) || undefined,
      };
    });
  return relevant;
}
