export type TaskStatus = 'inbox' | 'planned' | 'in_progress' | 'completed' | 'cancelled';
export type BlockStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled' | 'missed';
export type MissedAge = 'recent' | 'stale';
export type Priority = 'low' | 'medium' | 'high';
export type ExecutionEvent = 'started' | 'completed' | 'postponed' | 'cancelled' | 'resumed' | 'missed';
export type ProposalStatus = 'pending' | 'confirmed' | 'rejected' | 'expired' | 'superseded';
export type ExpressionStyle = 'minimal' | 'rational' | 'warm' | 'enthusiastic';
export type SupervisionLevel = 'gentle' | 'standard' | 'strict';
export type PersonaId = 'alice' | 'whale_girl';
export type ModelProviderId = 'mock' | 'ollama' | 'openai_compatible';
export type RecurrenceFrequency = 'daily' | 'weekly';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  weekdays?: number[];
  nextStartAt: string;
  endAt?: string;
}

export interface Task {
  id: string;
  parentTaskId?: string;
  seriesId?: string;
  title: string;
  notes: string;
  firstAction?: string;
  status: TaskStatus;
  priority: Priority;
  estimatedMinutes: number;
  recurrence?: RecurrenceRule;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarBlock {
  id: string;
  taskId: string;
  seriesId?: string;
  occurrenceKey?: string;
  title: string;
  startAt: string;
  endAt: string;
  timezone: string;
  status: BlockStatus;
  reminderMinutesBefore: number;
  reminderOverrideMinutes?: number;
  createdAt: string;
  updatedAt: string;
  rescheduledFromBlockId?: string;
}

export interface ExecutionRecord {
  id: string;
  taskId: string;
  blockId: string;
  event: ExecutionEvent;
  occurredAt: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface RecentHistoryItem {
  taskTitle: string;
  estimatedMinutes: number;
  actualMinutes: number;
  completedAt: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  provider?: string;
  channel?: 'alice' | 'analysis';
  analysisSummary?: { headline: string; evidence: string[]; suggestion: string };
  personaId?: PersonaId;
  interaction?: 'chat' | 'plan' | 'diary';
  noteId?: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  images?: Array<{ id: string; dataUrl: string }>;
  authorPersona?: PersonaId;
  diaryDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderReceipt {
  id: string;
  deliveredAt: string;
}

export type RecurrencePattern = 'daily' | 'weekly' | 'interval' | 'monthly';

export interface RecurrenceRuleDraft {
  title: string;
  frequency: RecurrencePattern;
  interval: number;
  weekdays: number[];
  month_days: number[];
  start_time: string;
  duration_minutes: number;
  time_source: 'user' | 'suggested';
}

export interface RecurrencePeriodDraft {
  name: string;
  start_date: string;
  end_date: string | null;
  rules: RecurrenceRuleDraft[];
}

export interface RecurrenceProposalPayload {
  kind: 'recurrence';
  title: string;
  periods: RecurrencePeriodDraft[];
  rationale: string;
}

export interface RecurrencePlan {
  id: string;
  title: string;
  timezone: string;
  periods: RecurrencePeriodDraft[];
  excludedKeys: string[];
  createdAt: string;
  updatedAt: string;
}

export interface StoredProposal {
  id: string;
  messageId: string;
  kind: 'create_schedule' | 'reschedule' | 'cancel' | 'breakdown' | 'adjust_schedule' | 'shift_group' | 'recurrence';
  planningId?: string;
  payload: Record<string, unknown>;
  status: ProposalStatus;
  createdAt: string;
  expiresAt: string;
  resolvedAt?: string;
}

export interface ScheduleMove {
  block_id: string;
  title?: string;
  from_start_at: string;
  from_end_at: string;
  start_at: string;
  end_at: string;
}

export interface AdjustSchedulePayload {
  kind: 'adjust_schedule';
  title: string;
  start_at: string;
  end_at: string;
  estimated_minutes: number;
  priority: Priority;
  rationale: string;
  moves: ScheduleMove[];
}

export interface ShiftGroupPayload {
  kind: 'shift_group';
  title: string;
  rationale: string;
  moves: ScheduleMove[];
}

export interface PromptOverrides {
  base_system_prompt?: string;
  persona_prompts?: Record<string, string>;
  expression_style_prompts?: Record<string, string>;
  supervision_prompts?: Record<string, string>;
  output_rules?: string[];
  note_title_prompt?: string;
}

export interface BreakdownStepDraft {
  title: string;
  estimated_minutes: number;
}

export interface BreakdownProposalPayload {
  kind: 'breakdown';
  title: string;
  start_at: string;
  priority: Priority;
  rationale: string;
  steps: BreakdownStepDraft[];
}

export interface UserPreferences {
  id: 'default';
  personaId: PersonaId;
  modelProvider: ModelProviderId;
  modelName: string;
  relayBaseUrl: string;
  expressionStyle: ExpressionStyle;
  supervisionLevel: SupervisionLevel;
  locale: 'zh-CN';
  timezone: string;
  emojiEnabled: boolean;
  celebrationAnimationEnabled: boolean;
  celebrationSoundEnabled: boolean;
  reminderMinutesBefore: number;
  missedTaskAction: 'notify' | 'reschedule';
  dailyBriefEnabled: boolean;
  encouragementEnabled: boolean;
  apiBaseUrl: string;
  developerModeEnabled: boolean;
  androidRemindersEnabled?: boolean;
  analysisLastGeneratedAt?: string;
  promptOverrides?: PromptOverrides;
  conversationMemory?: {
    summary: string;
    through: string;
    updatedAt: string;
    personaId: PersonaId;
  };
}

export interface AliceBackup {
  schemaVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  exportedAt: string;
  tasks: Task[];
  calendarBlocks: CalendarBlock[];
  executionRecords: ExecutionRecord[];
  messages: ConversationMessage[];
  proposals: StoredProposal[];
  notes: Note[];
  reminderReceipts?: ReminderReceipt[];
  recurrencePlans?: RecurrencePlan[];
  preferences: UserPreferences[];
}
