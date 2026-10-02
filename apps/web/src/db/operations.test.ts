import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AliceDatabase, initializeDatabase } from './database';
import {
  confirmProposal,
  exportData,
  importData,
  ProposalStateError,
  quickAddToday,
  startBlock,
  completeBlock,
} from './operations';

let database: AliceDatabase;

beforeEach(async () => {
  database = new AliceDatabase(`alice-test-${crypto.randomUUID()}`);
  await initializeDatabase(database);
});

afterEach(async () => {
  await database.delete();
});

describe('proposal transaction', () => {
  it('确认创建草案后原子写入任务与时间块，且不可重复确认', async () => {
    const start = new Date(Date.now() + 3_600_000);
    const end = new Date(start.getTime() + 1_800_000);
    await database.proposals.add({
      id: 'p1', messageId: 'm1', kind: 'create_schedule', status: 'pending',
      payload: { kind: 'create_schedule', title: '学习 AIGC', start_at: start.toISOString(), end_at: end.toISOString(), estimated_minutes: 30, priority: 'medium' },
      createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    await confirmProposal('p1', 'Asia/Shanghai', database);
    expect(await database.tasks.count()).toBe(1);
    expect(await database.calendarBlocks.count()).toBe(1);
    expect((await database.proposals.get('p1'))?.status).toBe('confirmed');
    await expect(confirmProposal('p1', 'Asia/Shanghai', database)).rejects.toBeInstanceOf(ProposalStateError);
  });
});

describe('manual offline flow', () => {
  it('无需 AI 即可创建、开始、完成并留下不可变事件', async () => {
    await quickAddToday('先做 25 分钟', 'Asia/Shanghai', database);
    const block = await database.calendarBlocks.toCollection().first();
    expect(block).toBeDefined();
    await startBlock(block!.id, database);
    await completeBlock(block!.id, database);
    expect((await database.tasks.toCollection().first())?.status).toBe('completed');
    expect((await database.executionRecords.orderBy('occurredAt').toArray()).map((row) => row.event)).toEqual(['started', 'completed']);
  });

  it('导出和导入可完整往返', async () => {
    await quickAddToday('备份测试', 'Asia/Shanghai', database);
    const backup = await exportData(database);
    const target = new AliceDatabase(`alice-import-${crypto.randomUUID()}`);
    try {
      await importData(backup, target);
      expect((await target.tasks.toCollection().first())?.title).toBe('备份测试');
      expect(await target.preferences.get('default')).toBeDefined();
    } finally {
      await target.delete();
    }
  });
});
