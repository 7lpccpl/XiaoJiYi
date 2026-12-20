import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AliceDatabase, initializeDatabase } from '../db/database';
import { clearAllData, createNote, exportData, updateNote } from '../db/operations';
import type { AliceBackup } from '../domain/types';
import { getAccount, getCloudSnapshot, putCloudSnapshot } from './account-api';
import { SyncConflictError, syncNow } from './sync-client';

vi.mock('./account-api', () => ({
  getAccount: vi.fn(), getCloudSnapshot: vi.fn(), putCloudSnapshot: vi.fn(),
}));

let database: AliceDatabase;
let cloud: { revision: number; backup: AliceBackup | null };

beforeEach(async () => {
  database = new AliceDatabase(`alice-sync-test-${crypto.randomUUID()}`);
  await initializeDatabase(database);
  cloud = { revision: 0, backup: null };
  vi.mocked(getAccount).mockResolvedValue({ user_id: 'alice', username: 'alice', session_id: 's1' });
  vi.mocked(getCloudSnapshot).mockImplementation(async () => structuredClone(cloud));
  vi.mocked(putCloudSnapshot).mockImplementation(async (_url, expected, backup) => {
    if (expected !== cloud.revision) throw new Error('409');
    cloud = { revision: cloud.revision + 1, backup: structuredClone(backup) };
    return { revision: cloud.revision };
  });
});

afterEach(async () => {
  vi.resetAllMocks();
  await database.delete();
});

describe('account snapshot synchronization', () => {
  it('uploads only after confirmation and pulls cloud content to a fresh device', async () => {
    const note = await createNote(database);
    await updateNote(note.id, { title: '验收', content: '电脑上的内容' }, database);
    expect(await syncNow('https://alice.example', false, undefined, database)).toContain('尚未启用');
    expect(cloud.backup).toBeNull();
    expect(await syncNow('https://alice.example', true, undefined, database)).toContain('同步完成');
    expect(cloud.backup?.notes[0].content).toBe('电脑上的内容');
    expect((await database.syncState.get('alice'))?.enabled).toBe(true);

    const second = new AliceDatabase(`alice-sync-second-${crypto.randomUUID()}`);
    try {
      await initializeDatabase(second);
      await syncNow('https://alice.example', true, undefined, second);
      expect((await exportData(second)).notes[0].content).toBe('电脑上的内容');
      expect((await second.syncState.get('alice'))?.revision).toBe(1);
    } finally { await second.delete(); }
  });

  it('stops before overwriting when the same note changed on both devices', async () => {
    const note = await createNote(database);
    await updateNote(note.id, { title: '验收', content: '旧内容' }, database);
    await syncNow('https://alice.example', true, undefined, database);
    await updateNote(note.id, { title: '验收', content: '本机新内容' }, database);
    const remote = structuredClone(cloud.backup!);
    remote.notes[0].content = '手机新内容';
    cloud = { revision: 2, backup: remote };
    await expect(syncNow('https://alice.example', true, undefined, database))
      .rejects.toBeInstanceOf(SyncConflictError);
    expect((await database.notes.get(note.id))?.content).toBe('本机新内容');
    expect(cloud.backup?.notes[0].content).toBe('手机新内容');
  });

  it('clearing local data pauses sync and does not delete the cloud copy', async () => {
    const note = await createNote(database);
    await updateNote(note.id, { title: '保留', content: '云端仍有正文' }, database);
    await syncNow('https://alice.example', true, undefined, database);
    await clearAllData(database);
    expect((await database.syncState.get('alice'))?.enabled).toBe(false);
    expect(await syncNow('https://alice.example', false, undefined, database)).toContain('尚未启用');
    expect(cloud.backup?.notes[0].content).toBe('云端仍有正文');
    await syncNow('https://alice.example', true, undefined, database);
    expect((await database.notes.get(note.id))?.content).toBe('云端仍有正文');
  });
});
