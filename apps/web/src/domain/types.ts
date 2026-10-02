export type TaskStatus = 'inbox' | 'planned' | 'in_progress' | 'completed' | 'cancelled';
export type BlockStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled';
export type Priority = 'low' | 'medium' | 'high';
export type ExecutionEvent = 'started' | 'completed' | 'postponed' | 'cancelled' | 'resumed';
export type ProposalStatus = 'pending' | 'confirmed' | 'rejected' | 'expired';
export type ExpressionStyle = 'minimal' | 'rational' | 'warm' | 'enthusiastic';
export type SupervisionLevel = 'gentle' | 'standard' | 'strict';

export interface Task {
  id: string;
  title: string;
  notes: string;
  status: TaskStatus;
  priority: Priority;
  estimatedMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarBlock {
  id: string;
  taskId: string;
  title: string;
  startAt: string;
  endAt: string;
  timezone: string;
  status: BlockStatus;
  reminderMinutesBefore: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionRecord {
  id: string;
  taskId: string;
  blockId: string;
  event: ExecutionEvent;
  occurredAt: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  provider?: string;
}

export interface StoredProposal {
  id: string;
  messageId: string;
  kind: 'create_schedule' | 'reschedule' | 'cancel';
  payload: Record<string, unknown>;
  status: ProposalStatus;
  createdAt: string;
  expiresAt: string;
  resolvedAt?: string;
}

export interface UserPreferences {
  id: 'default';
  expressionStyle: ExpressionStyle;
  supervisionLevel: SupervisionLevel;
  locale: 'zh-CN';
  timezone: string;
  emojiEnabled: boolean;
  celebrationAnimationEnabled: boolean;
  celebrationSoundEnabled: boolean;
}

export interface AliceBackup {
  schemaVersion: 1;
  exportedAt: string;
  tasks: Task[];
  calendarBlocks: CalendarBlock[];
  executionRecords: ExecutionRecord[];
  messages: ConversationMessage[];
  proposals: StoredProposal[];
  preferences: UserPreferences[];
}

