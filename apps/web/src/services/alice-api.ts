import type { components } from '@alice/contracts';

import type { CalendarBlock, ConversationMessage, RecentHistoryItem, UserPreferences } from '../domain/types';
import type { AnalysisTaskContext } from '../analytics/analysis-context';
import { useUiStore } from '../state/ui';
import { getRelayKey } from './relay-session';
import { accountAuthHeaders, modelCredentials } from './account-api';
import { isAndroidApp } from '../platform';

export type AssistantResponse = components['schemas']['AssistantResponse'];
export type AnalysisResponse = components['schemas']['AnalysisResponse'];

const DEFAULT_API_URL = import.meta.env.VITE_ALICE_API_URL
  || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : window.location.origin);
const normalizeApiUrl = (value?: string) => (value || DEFAULT_API_URL).replace(/\/$/, '');

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html') || /^\s*</.test(text)) {
      throw new Error('小记忆 API 返回了网页内容。请在设置中填写云服务器的 小记忆 API 地址，不要填写中转站网页地址或 127.0.0.1。');
    }
    throw new Error(fallback);
  }
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  const text = await response.text();
  try {
    const body = JSON.parse(text) as { detail?: { message?: string } | string };
    if (typeof body.detail === 'string') return body.detail;
    if (body.detail?.message) return body.detail.message;
  } catch {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html') || /^\s*</.test(text)) {
      return '小记忆 API 返回了网页内容。请在设置中填写云服务器的 小记忆 API 地址，不要填写中转站网页地址或 127.0.0.1。';
    }
  }
  return fallback;
}

function buildCalendarContext(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const year = Number(value('year'));
  const month = Number(value('month'));
  const day = Number(value('day'));
  const hour = Number(value('hour'));
  const minute = Number(value('minute'));
  const localDate = new Date(Date.UTC(year, month - 1, day));
  const isoDate = (offsetDays: number) => {
    const target = new Date(localDate);
    target.setUTCDate(target.getUTCDate() + offsetDays);
    return target.toISOString().slice(0, 10);
  };
  return {
    current_date: isoDate(0),
    year,
    month,
    day,
    weekday: localDate.getUTCDay(),
    current_time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute,
  };
}

function personaSettings(preferences: UserPreferences) {
  return { persona_id: preferences.personaId, expression_style: preferences.expressionStyle,
    supervision_level: preferences.supervisionLevel, emoji_enabled: preferences.emojiEnabled,
    celebration_animation_enabled: preferences.celebrationAnimationEnabled,
    celebration_sound_enabled: preferences.celebrationSoundEnabled };
}

export async function requestAssistantResponse(input: {
  message: string;
  preferences: UserPreferences;
  recentMessages: ConversationMessage[];
  scheduleSummary: CalendarBlock[];
  apiBaseUrl?: string;
  recentHistory?: RecentHistoryItem[];
  relayApiKey?: string;
}): Promise<AssistantResponse> {
  const url = `${normalizeApiUrl(input.apiBaseUrl)}/api/v1/assistant/respond`;
  const now = new Date();
  const requestBody = {
    message: input.message,
    timezone: input.preferences.timezone,
    client_now: now.toISOString(),
    calendar_context: buildCalendarContext(input.preferences.timezone, now),
    preferences: personaSettings(input.preferences),
    recent_messages: input.recentMessages.slice(-8).map(({ role, content }) => ({ role, content })),
    schedule_summary: input.scheduleSummary.slice(0, 20).map((block) => ({
      id: block.id,
      title: block.title,
      start_at: block.startAt,
      end_at: block.endAt,
      status: block.status,
    })),
    recent_history: (input.recentHistory ?? []).slice(-20).map((item) => ({
      task_title: item.taskTitle,
      estimated_minutes: item.estimatedMinutes,
      actual_minutes: item.actualMinutes,
      completed_at: item.completedAt,
    })),
    model_provider: input.preferences.modelProvider,
    model: input.preferences.modelName,
    relay_base_url: input.preferences.modelProvider === 'openai_compatible'
      ? input.preferences.relayBaseUrl
      : undefined,
    prompt_overrides: input.preferences.promptOverrides,
  };
  const relayKey = input.preferences.modelProvider === 'openai_compatible' ? (input.relayApiKey ?? getRelayKey()) : '';
  if (input.preferences.modelProvider === 'openai_compatible' && !relayKey) {
    throw new Error('请先在设置页填写中转站密钥。');
  }
  if (input.preferences.modelProvider === 'openai_compatible' && isAndroidApp()) {
    const { directAssistantResponse } = await import('./direct-relay');
    return directAssistantResponse(requestBody, input.preferences, relayKey);
  }
  const startedAt = performance.now();
  const debug = input.preferences.developerModeEnabled;
  if (debug) {
    useUiStore.getState().addDebugEvent({ type: 'request', label: `POST ${url}`, payload: requestBody });
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: modelCredentials(),
      headers: {
        'Content-Type': 'application/json',
        ...(relayKey ? { 'X-Alice-Relay-Key': relayKey } : {}),
        ...(await accountAuthHeaders()),
      },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    if (debug) {
      useUiStore.getState().addDebugEvent({
        type: 'error',
        label: `NETWORK ${url}`,
        durationMs: Math.round(performance.now() - startedAt),
        payload: error instanceof Error ? error.message : String(error),
      });
    }
    throw error;
  }
  if (!response.ok) {
    const message = await readApiError(response, '小记忆 服务暂时不可用。你的本地日程仍可正常使用。');
    if (debug) {
      useUiStore.getState().addDebugEvent({
        type: 'error',
        label: `${response.status} ${url}`,
        durationMs: Math.round(performance.now() - startedAt),
        payload: message,
      });
    }
    throw new Error(message);
  }
  const body = await readJson<AssistantResponse>(response, '小记忆 API 返回的数据格式无法识别。请检查 API 地址和服务状态。');
  if (debug) {
    useUiStore.getState().addDebugEvent({
      type: 'response',
      label: `${response.status} ${url}`,
      durationMs: Math.round(performance.now() - startedAt),
      payload: body,
    });
  }
  return body;
}

export async function requestConversationResponse(input: {
  purpose: 'chat' | 'diary' | 'memory'; message: string; day: string;
  dayContext: Record<string, unknown>; preferences: UserPreferences; recentMessages: ConversationMessage[];
  memorySummary?: string;
}): Promise<components['schemas']['ConversationResponse']> {
  const prefs = input.preferences;
  const relayKey = prefs.modelProvider === 'openai_compatible' ? getRelayKey() : '';
  if (prefs.modelProvider === 'openai_compatible' && !relayKey) throw new Error('请先在设置页填写中转站密钥。');
  const body = { purpose: input.purpose, message: input.message, day: input.day,
    day_context: input.dayContext, timezone: prefs.timezone, client_now: new Date().toISOString(),
    preferences: personaSettings(prefs), prompt_overrides: prefs.promptOverrides,
    memory_summary: input.memorySummary,
    recent_messages: input.recentMessages.filter((item) => item.role === 'user' || !item.personaId || item.personaId === prefs.personaId)
      .slice(-40).map(({ role, content }) => ({ role, content: content.slice(0, 2000) })),
    model_provider: prefs.modelProvider, model: prefs.modelName,
    relay_base_url: prefs.modelProvider === 'openai_compatible' ? prefs.relayBaseUrl : undefined,
  };
  if (prefs.modelProvider === 'openai_compatible' && isAndroidApp()) {
    const { directConversationResponse } = await import('./direct-relay');
    return directConversationResponse(body, prefs, relayKey);
  }
  const response = await fetch(`${normalizeApiUrl(prefs.apiBaseUrl)}/api/v1/conversation/respond`, {
    method: 'POST', credentials: modelCredentials(),
    headers: { 'Content-Type': 'application/json', ...(relayKey ? { 'X-Alice-Relay-Key': relayKey } : {}), ...(await accountAuthHeaders()) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await readApiError(response, '暂时无法聊天，请重试。'));
  return readJson<components['schemas']['ConversationResponse']>(response, '没有收到聊天文字。');
}

export async function requestAnalysisResponse(input: {
  mode: 'summary' | 'chat';
  message: string;
  preferences: UserPreferences;
  tasks: AnalysisTaskContext[];
  recentMessages: ConversationMessage[];
}): Promise<AnalysisResponse> {
  const url = `${normalizeApiUrl(input.preferences.apiBaseUrl)}/api/v1/analysis/respond`;
  const relayKey = input.preferences.modelProvider === 'openai_compatible' ? getRelayKey() : '';
  if (input.preferences.modelProvider === 'openai_compatible' && !relayKey) {
    throw new Error('请先在设置页填写中转站密钥。');
  }
  if (input.preferences.modelProvider === 'openai_compatible' && isAndroidApp()) {
    const { directAnalysisResponse } = await import('./direct-relay');
    return directAnalysisResponse({ mode: input.mode, message: input.message, timezone: input.preferences.timezone,
      preferences: personaSettings(input.preferences), prompt_overrides: input.preferences.promptOverrides,
      client_now: new Date().toISOString(), tasks: input.tasks,
      recent_messages: input.recentMessages.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 2000) })),
    }, input.preferences, relayKey);
  }
  const response = await fetch(url, {
    method: 'POST',
    credentials: modelCredentials(),
    headers: {
      'Content-Type': 'application/json',
      ...(relayKey ? { 'X-Alice-Relay-Key': relayKey } : {}),
      ...(await accountAuthHeaders()),
    },
    body: JSON.stringify({
      mode: input.mode,
      preferences: personaSettings(input.preferences),
      prompt_overrides: input.preferences.promptOverrides,
      message: input.message,
      timezone: input.preferences.timezone,
      client_now: new Date().toISOString(),
      tasks: input.tasks,
      recent_messages: input.recentMessages.slice(-8).map(({ role, content }) => ({ role, content: content.slice(0, 2000) })),
      model_provider: input.preferences.modelProvider,
      model: input.preferences.modelName,
      relay_base_url: input.preferences.modelProvider === 'openai_compatible'
        ? input.preferences.relayBaseUrl : undefined,
    }),
  });
  if (!response.ok) throw new Error(await readApiError(response, 'Alice 暂时无法分析，本地记录不受影响。'));
  return readJson<AnalysisResponse>(response, 'Alice 分析结果无法识别。');
}

export async function getApiHealth(apiBaseUrl?: string): Promise<components['schemas']['HealthResponse']> {
  const response = await fetch(`${normalizeApiUrl(apiBaseUrl)}/api/v1/health`);
  if (!response.ok) throw new Error(await readApiError(response, 'unavailable'));
  return readJson<components['schemas']['HealthResponse']>(response, 'unavailable');
}

export async function getApiSettings(apiBaseUrl?: string): Promise<components['schemas']['SettingsResponse']> {
  const response = await fetch(`${normalizeApiUrl(apiBaseUrl)}/api/v1/settings`);
  if (!response.ok) throw new Error(await readApiError(response, 'unavailable'));
  return readJson<components['schemas']['SettingsResponse']>(response, 'unavailable');
}

export async function getRelayModels(input: {
  apiBaseUrl?: string;
  relayBaseUrl: string;
  apiKey: string;
}): Promise<string[]> {
  if (isAndroidApp()) {
    const { directRelayModels } = await import('./direct-relay');
    return directRelayModels(input.relayBaseUrl, input.apiKey);
  }
  const response = await fetch(`${normalizeApiUrl(input.apiBaseUrl)}/api/v1/relay/models`, {
    method: 'POST',
    credentials: modelCredentials(),
    headers: {
      'Content-Type': 'application/json',
      'X-Alice-Relay-Key': input.apiKey,
      ...(await accountAuthHeaders()),
    },
    body: JSON.stringify({ relay_base_url: input.relayBaseUrl }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response, '无法读取中转站模型列表。'));
  }
  const body = await readJson<components['schemas']['RelayModelsResponse']>(response, '中转站返回的数据格式无法识别。请检查 小记忆 API 地址。');
  return body.models;
}

export async function suggestNoteTitle(input: {
  content: string;
  preferences: UserPreferences;
  apiBaseUrl?: string;
}): Promise<string> {
  const relayKey = input.preferences.modelProvider === 'openai_compatible' ? getRelayKey() : '';
  if (input.preferences.modelProvider === 'openai_compatible' && isAndroidApp()) {
    const { directNoteTitle } = await import('./direct-relay');
    return directNoteTitle(input.content, input.preferences, relayKey);
  }
  const response = await fetch(`${normalizeApiUrl(input.apiBaseUrl)}/api/v1/notes/suggest-title`, {
    method: 'POST',
    credentials: modelCredentials(),
    headers: { 'Content-Type': 'application/json', ...(relayKey ? { 'X-Alice-Relay-Key': relayKey } : {}), ...(await accountAuthHeaders()) },
    body: JSON.stringify({
      content: input.content,
      model_provider: input.preferences.modelProvider,
      model: input.preferences.modelName,
      relay_base_url: input.preferences.modelProvider === 'openai_compatible' ? input.preferences.relayBaseUrl : undefined,
      prompt_overrides: input.preferences.promptOverrides,
    }),
  });
  if (!response.ok) {
    throw new Error(await readApiError(response, '暂时无法为便签生成标题。'));
  }
  const body = await readJson<components['schemas']['NoteTitleResponse']>(response, '便签标题返回的数据格式无法识别。请检查 小记忆 API 地址。');
  return body.title;
}

export async function getDeveloperInfo(apiBaseUrl?: string): Promise<components['schemas']['DeveloperInfoResponse']> {
  const response = await fetch(`${normalizeApiUrl(apiBaseUrl)}/api/v1/developer/info`, {
    credentials: modelCredentials(), headers: await accountAuthHeaders(),
  });
  if (!response.ok) throw new Error('unavailable');
  return (await response.json()) as components['schemas']['DeveloperInfoResponse'];
}
