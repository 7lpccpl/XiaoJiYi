import { describe, it, expect } from 'vitest';
import { AliceDatabase } from '../db/database';
import { addMessage, saveDiary, exportData, importData } from '../db/operations';
import { buildDayContext } from './day-context';
import { splitStickers } from './stickers';
import type { CalendarBlock, ExecutionRecord } from './types';

describe('character diary', () => {
  it('keeps user/reply chronology even when messages share a clock tick', async () => {
    const db = new AliceDatabase(`message-${crypto.randomUUID()}`);
    try {
      const user = await addMessage('user', '你好', 'test', db);
      const reply = await addMessage('assistant', '我在', 'test', db);
      expect(reply.createdAt > user.createdAt).toBe(true);
      expect((await db.messages.orderBy('createdAt').toArray()).map((item) => item.role)).toEqual(['user', 'assistant']);
    } finally { await db.delete(); }
  });
  it('saves an attributed editable note and preserves it through backup restore', async () => {
    const db = new AliceDatabase(`diary-${crypto.randomUUID()}`);
    try {
      const note = await saveDiary('主人完成了阅读。[[sticker:happy]]', '2026-10-26', 'whale_girl', db);
      await db.notes.update(note.id, { content: '用户修订后的日记。' });
      const backup = await exportData(db);
      await importData(backup, db);
      expect(await db.notes.get(note.id)).toMatchObject({ authorPersona: 'whale_girl', diaryDate: '2026-10-26', content: '用户修订后的日记。' });
      expect(await db.calendarBlocks.count()).toBe(0);
      await expect(saveDiary('', '2026-10-26', 'alice', db)).rejects.toThrow();
      expect(await db.notes.count()).toBe(1);
    } finally { await db.delete(); }
  });

  it('uses the local date, real start offset and distinguishes pending from missed', () => {
    const block = { id: 'a', taskId: 'a', title: '阅读', status: 'planned', startAt: '2026-10-25T23:30:00Z', endAt: '2026-10-26T00:00:00Z' } as CalendarBlock;
    const events = [{ blockId: 'a', event: 'started', occurredAt: '2026-10-25T23:42:00Z' }] as ExecutionRecord[];
    const context = buildDayContext('2026-10-26', 'Asia/Shanghai', [], [block], events);
    expect(context.tasks[0]).toMatchObject({ status: '未开始', start_offset_minutes: 12 });
    expect(buildDayContext('2026-10-25', 'Asia/Shanghai', [], [block], events).total).toBe(0);
  });

  it('renders only allowed built-in resources and caps the image count', () => {
    expect(splitStickers('hi [[sticker:happy]] [[sticker:evil]]')).toContainEqual({ sticker: 'happy' });
    expect(splitStickers('[[sticker:evil]]').some((part) => 'sticker' in part)).toBe(false);
    expect(splitStickers('[[sticker:happy]]'.repeat(4)).filter((part) => 'sticker' in part)).toHaveLength(2);
  });
});
