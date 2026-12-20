import Dexie, { type EntityTable } from 'dexie';

import type {
  CalendarBlock,
  ConversationMessage,
  ExecutionRecord,
  Note,
  ReminderReceipt,
  RecurrencePlan,
  StoredProposal,
  Task,
  UserPreferences,
  AliceBackup,
} from '../domain/types';

export interface SyncState {
  id: string;
  revision: number;
  backup: AliceBackup | null;
  enabled: boolean;
  locked?: boolean;
}

export class AliceDatabase extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  calendarBlocks!: EntityTable<CalendarBlock, 'id'>;
  executionRecords!: EntityTable<ExecutionRecord, 'id'>;
  messages!: EntityTable<ConversationMessage, 'id'>;
  proposals!: EntityTable<StoredProposal, 'id'>;
  preferences!: EntityTable<UserPreferences, 'id'>;
  notes!: EntityTable<Note, 'id'>;
  reminderReceipts!: EntityTable<ReminderReceipt, 'id'>;
  recurrencePlans!: EntityTable<RecurrencePlan, 'id'>;
  syncState!: EntityTable<SyncState, 'id'>;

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
    this.version(2).stores({
      tasks: 'id, status, updatedAt, priority',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    }).upgrade((transaction) =>
      transaction.table('preferences').toCollection().modify((preferences: Record<string, unknown>) => {
        preferences.reminderMinutesBefore ??= 10;
        preferences.missedTaskAction ??= 'notify';
        preferences.dailyBriefEnabled ??= true;
        preferences.encouragementEnabled ??= true;
        preferences.apiBaseUrl ??= 'http://127.0.0.1:8000';
        preferences.developerModeEnabled ??= false;
      }),
    );
    this.version(3).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    });
    this.version(4).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    }).upgrade((transaction) =>
      transaction.table('preferences').toCollection().modify((preferences: Record<string, unknown>) => {
        preferences.personaId ??= 'alice';
      }),
    );
    this.version(5).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    }).upgrade((transaction) =>
      transaction.table('preferences').toCollection().modify((preferences: Record<string, unknown>) => {
        preferences.modelProvider ??= 'mock';
        preferences.modelName ??= 'deterministic-zh-scheduler';
      }),
    );
    this.version(6).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
    }).upgrade((transaction) =>
      transaction.table('preferences').toCollection().modify((preferences: Record<string, unknown>) => {
        preferences.relayBaseUrl ??= '';
      }),
    );
    this.version(7).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, status, createdAt, expiresAt',
      preferences: 'id',
      notes: 'id, updatedAt, createdAt',
    });
    this.version(8).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId',
      calendarBlocks: 'id, taskId, startAt, endAt, status',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, planningId, status, createdAt, expiresAt',
      preferences: 'id',
      notes: 'id, updatedAt, createdAt',
      reminderReceipts: 'id, deliveredAt',
    });
    this.version(9).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId, seriesId',
      calendarBlocks: 'id, taskId, startAt, endAt, status, seriesId, &occurrenceKey',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, planningId, status, createdAt, expiresAt',
      preferences: 'id',
      notes: 'id, updatedAt, createdAt',
      reminderReceipts: 'id, deliveredAt',
      recurrencePlans: 'id, createdAt',
    });
    this.version(10).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId, seriesId',
      calendarBlocks: 'id, taskId, startAt, endAt, status, seriesId, &occurrenceKey',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, planningId, status, createdAt, expiresAt',
      preferences: 'id',
      notes: 'id, updatedAt, createdAt',
      reminderReceipts: 'id, deliveredAt',
      recurrencePlans: 'id, createdAt',
      syncState: 'id',
    });
    this.version(11).stores({
      tasks: 'id, status, updatedAt, priority, parentTaskId, seriesId',
      calendarBlocks: 'id, taskId, startAt, endAt, status, seriesId, &occurrenceKey',
      executionRecords: 'id, taskId, blockId, event, occurredAt',
      messages: 'id, role, createdAt',
      proposals: 'id, messageId, planningId, status, createdAt, expiresAt',
      preferences: 'id',
      notes: 'id, updatedAt, createdAt',
      reminderReceipts: 'id, deliveredAt',
      recurrencePlans: 'id, createdAt',
      syncState: 'id',
    }).upgrade((transaction) =>
      transaction.table('preferences').toCollection().modify((preferences: Record<string, unknown>) => {
        preferences.androidRemindersEnabled ??= true;
      }),
    );
  }
}

export const db = new AliceDatabase();

const defaultApiBaseUrl = import.meta.env.VITE_ALICE_API_URL
  || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : window.location.origin);

export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
}

export const defaultPreferences: UserPreferences = {
  id: 'default',
  personaId: 'alice',
  modelProvider: 'mock',
  modelName: 'deterministic-zh-scheduler',
  relayBaseUrl: '',
  expressionStyle: 'warm',
  supervisionLevel: 'standard',
  locale: 'zh-CN',
  timezone: browserTimezone(),
  emojiEnabled: true,
  celebrationAnimationEnabled: false,
  celebrationSoundEnabled: false,
  reminderMinutesBefore: 10,
  missedTaskAction: 'notify',
  dailyBriefEnabled: true,
  encouragementEnabled: true,
  apiBaseUrl: defaultApiBaseUrl,
  developerModeEnabled: false,
  androidRemindersEnabled: true,
};

export async function initializeDatabase(database: AliceDatabase = db): Promise<void> {
  const preferences = await database.preferences.get('default');
  if (!preferences) await database.preferences.put(defaultPreferences);
  else await database.preferences.put({ ...defaultPreferences, ...preferences });
}
