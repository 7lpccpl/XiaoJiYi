import Dexie, { type EntityTable } from 'dexie';

import type {
  CalendarBlock,
  ConversationMessage,
  ExecutionRecord,
  StoredProposal,
  Task,
  UserPreferences,
} from '../domain/types';

export class AliceDatabase extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  calendarBlocks!: EntityTable<CalendarBlock, 'id'>;
  executionRecords!: EntityTable<ExecutionRecord, 'id'>;
  messages!: EntityTable<ConversationMessage, 'id'>;
  proposals!: EntityTable<StoredProposal, 'id'>;
  preferences!: EntityTable<UserPreferences, 'id'>;

  constructor(name = 'alice') {
    super(name);
    this.version(1).stores({
      tasks: 'id, status, updatedAt, priority',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    });
  }
}

export const db = new AliceDatabase();

export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
}

export const defaultPreferences: UserPreferences = {
  id: 'default',
  expressionStyle: 'warm',
  supervisionLevel: 'standard',
  locale: 'zh-CN',
  timezone: browserTimezone(),
  emojiEnabled: true,
  celebrationAnimationEnabled: false,
  celebrationSoundEnabled: false,
};

export async function initializeDatabase(database: AliceDatabase = db): Promise<void> {
  const preferences = await database.preferences.get('default');
  if (!preferences) await database.preferences.put(defaultPreferences);
}

