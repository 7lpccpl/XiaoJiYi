import type { components } from '@alice/contracts';

import type { CalendarBlock, ConversationMessage, UserPreferences } from '../domain/types';

export type AssistantResponse = components['schemas']['AssistantResponse'];

const API_URL = import.meta.env.VITE_ALICE_API_URL || 'http://127.0.0.1:8000';

export async function requestAssistantResponse(input: {
  message: string;
  preferences: UserPreferences;
  recentMessages: ConversationMessage[];
  scheduleSummary: CalendarBlock[];
}): Promise<AssistantResponse> {
  const response = await fetch(`${API_URL}/api/v1/assistant/respond`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: input.message,
      timezone: input.preferences.timezone,
      client_now: new Date().toISOString(),
      preferences: {
        expression_style: input.preferences.expressionStyle,
        supervision_level: input.preferences.supervisionLevel,
        emoji_enabled: input.preferences.emojiEnabled,
        celebration_animation_enabled: input.preferences.celebrationAnimationEnabled,
        celebration_sound_enabled: input.preferences.celebrationSoundEnabled,
      },
      recent_messages: input.recentMessages.slice(-8).map(({ role, content }) => ({ role, content })),
      schedule_summary: input.scheduleSummary.slice(0, 20).map((block) => ({
        id: block.id,
        title: block.title,
        start_at: block.startAt,
        end_at: block.endAt,
        status: block.status,
      })),
    }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: { message?: string } } | null;
    throw new Error(body?.detail?.message || 'Alice 服务暂时不可用。你的本地日程仍可正常使用。');
  }
  return (await response.json()) as AssistantResponse;
}

export async function getApiHealth(): Promise<components['schemas']['HealthResponse']> {
  const response = await fetch(`${API_URL}/api/v1/health`);
  if (!response.ok) throw new Error('unavailable');
  return (await response.json()) as components['schemas']['HealthResponse'];
}

