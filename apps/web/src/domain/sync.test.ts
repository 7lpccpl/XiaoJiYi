import { describe, expect, it } from 'vitest';

import { mergeBackups } from './sync';
import type { AliceBackup, Note } from './types';

const empty = (): AliceBackup => ({
  schemaVersion: 9, exportedAt: '2026-10-14T00:00:00Z', tasks: [], calendarBlocks: [],
  executionRecords: [], messages: [], proposals: [], notes: [], reminderReceipts: [],
  recurrencePlans: [], preferences: [],
});
const note = (id: string, content: string): Note => ({
  id, title: id, content, createdAt: '2026-10-14T00:00:00Z', updatedAt: '2026-10-14T00:00:00Z',
});

describe('three-way backup merge', () => {
  it('combines independent chat and note additions', () => {
    const local = empty();
    local.notes = [note('a', '本机')];
    const remote = empty();
    remote.notes = [note('b', '云端')];
    const result = mergeBackups(empty(), local, remote);
    expect(result.conflicts).toEqual([]);
    expect(result.backup.notes.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('does not silently overwrite simultaneous edits or a deletion', () => {
    const base = empty();
    base.notes = [note('a', '原文')];
    const local = empty();
    local.notes = [note('a', '本机编辑')];
    const remote = empty();
    remote.notes = [note('a', '云端编辑')];
    expect(mergeBackups(base, local, remote).conflicts).toEqual([{ table: 'notes', id: 'a' }]);
    local.notes = [];
    expect(mergeBackups(base, local, remote).conflicts).toEqual([{ table: 'notes', id: 'a' }]);
  });

  it('propagates a deletion when the other device did not edit it', () => {
    const base = empty();
    base.notes = [note('a', '原文')];
    const remote = empty();
    remote.notes = [...base.notes];
    expect(mergeBackups(base, empty(), remote).backup.notes).toEqual([]);
  });
});
