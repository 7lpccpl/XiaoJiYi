import type { CalendarBlock, ExecutionRecord, Task } from './types';
import { dateInTimezone } from './recurrence';

export function buildDayContext(day: string, timezone: string, tasks: Task[], blocks: CalendarBlock[], records: ExecutionRecord[]) {
  const statusNames = { planned: '未开始', in_progress: '进行中', completed: '已完成', missed: '已错过', cancelled: '已取消' };
  const relevant = blocks.filter((block) => dateInTimezone(new Date(block.startAt), timezone) === day ||
    records.some((record) => record.blockId === block.id && dateInTimezone(new Date(record.occurredAt), timezone) === day));
  return {
    day, total: relevant.length, omitted: Math.max(0, relevant.length - 100),
    tasks: relevant.slice(0, 100).map((block) => {
      const events = records.filter((record) => record.blockId === block.id).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
      const started = events.find((record) => record.event === 'started');
      const completed = [...events].reverse().find((record) => record.event === 'completed');
      return { title: block.title.slice(0, 200), status: statusNames[block.status],
        planned_start: block.startAt, planned_end: block.endAt,
        actual_start: started?.occurredAt, actual_end: completed?.occurredAt,
        estimated_minutes: tasks.find((task) => task.id === block.taskId)?.estimatedMinutes,
        actual_minutes: completed?.metadata?.actualMinutes,
        start_offset_minutes: started ? Math.round((Date.parse(started.occurredAt) - Date.parse(block.startAt)) / 60000) : undefined,
        postponed_count: events.filter((record) => record.event === 'postponed').length,
      };
    }),
  };
}
