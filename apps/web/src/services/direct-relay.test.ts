import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CapacitorHttp } from '@capacitor/core';

import { defaultPreferences } from '../db/database';
import { getRelayModels, requestAnalysisResponse, requestAssistantResponse, requestConversationResponse, suggestNoteTitle } from './alice-api';
import { directAssistantResponse, relayEndpoint } from './direct-relay';
import { saveRelayKey } from './relay-session';

const platform = vi.hoisted(() => ({ native: true }));
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return { ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => platform.native, getPlatform: () => platform.native ? 'android' : 'web' },
    CapacitorHttp: { request: vi.fn() },
  };
});

const preferences = { ...defaultPreferences, modelProvider: 'openai_compatible' as const,
  modelName: 'relay-model', relayBaseUrl: 'https://relay.example/v1', apiBaseUrl: 'http://192.168.1.99:8000' };
const valid = { reply: '草案已准备好，确认后再安排。', confidence: 0.9, explanation: '根据你的明确要求。', proposals: [] };
const proposal = { kind: 'create_schedule', title: '阅读', start_at: '2030-10-25T20:00:00+08:00',
  end_at: '2030-10-25T20:30:00+08:00', estimated_minutes: 30, rationale: '用户指定时段。' };
const request = { message: '安排阅读', preferences, recentMessages: [], scheduleSummary: [], apiBaseUrl: preferences.apiBaseUrl };

function respond(output: unknown, status = 200) {
  vi.mocked(CapacitorHttp.request).mockResolvedValue({ status, data: { choices: [{ message: { content: JSON.stringify(output) } }] }, headers: {}, url: preferences.relayBaseUrl });
}

beforeEach(() => {
  vi.clearAllMocks();
  platform.native = true;
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map<string, string>();
    vi.stubGlobal(name, { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } });
  }
  saveRelayKey('test-private-key');
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Computer is offline')));
});
afterEach(() => vi.unstubAllGlobals());

describe('Android HTTPS relay without 小记忆 API', () => {
  it('accepts plain chat and diary prose without JSON and injects only the selected profile', async () => {
    vi.mocked(CapacitorHttp.request).mockResolvedValue({ status: 200, data: { choices: [{ message: { content: '本鱼今天陪你读书。[[sticker:happy]]' } }] }, headers: {}, url: '' });
    for (const purpose of ['chat', 'diary'] as const) {
      const result = await requestConversationResponse({ purpose, message: '聊聊今天', day: '2026-10-26', dayContext: { tasks: [] },
        preferences: { ...preferences, personaId: 'whale_girl' }, recentMessages: [] });
      expect(result.reply).toContain('本鱼今天');
      const data = vi.mocked(CapacitorHttp.request).mock.calls.at(-1)![0].data;
      expect(data.messages[0].content).toContain('贪吃又嘴硬');
      expect(data.messages[0].content).not.toContain('晚潮');
      expect(data.messages[0].content).not.toContain('守灯');
      expect(data.messages[0].content).toContain('闲聊默认只回一句短话');
      expect(data.messages[0].content).toContain('[[sticker:meal]]');
      expect(data.messages[0].content).not.toContain('你是 Alice，一位可靠');
      expect(data.messages[0].content).not.toContain('JSON Schema');
      expect(data.response_format).toBeUndefined();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('compacts memory as plain text without sticker instructions', async () => {
    vi.mocked(CapacitorHttp.request).mockResolvedValue({ status: 200, data: { choices: [{ message: { content: '用户偏好短句。' } }] }, headers: {}, url: '' });
    const result = await requestConversationResponse({ purpose: 'memory', message: '浓缩', day: '2026-10-26', dayContext: {},
      memorySummary: '旧记忆', preferences, recentMessages: [{ id: 'a', role: 'user', content: '我喜欢短句。', createdAt: new Date().toISOString() }] });
    expect(result.reply).toBe('用户偏好短句。');
    const data = vi.mocked(CapacitorHttp.request).mock.calls.at(-1)![0].data;
    expect(data.messages[0].content).toContain('对话记忆浓缩');
    expect(data.messages[0].content).not.toContain('[[sticker:happy]]');
    expect(data.response_format).toBeUndefined();
  });
  it('reads models with native HTTPS, no computer, no redirects', async () => {
    vi.mocked(CapacitorHttp.request).mockResolvedValue({ status: 200, data: { data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] }, headers: {}, url: '' });
    expect(await getRelayModels({ apiBaseUrl: preferences.apiBaseUrl, relayBaseUrl: preferences.relayBaseUrl, apiKey: 'test-private-key' })).toEqual(['a', 'b']);
    expect(CapacitorHttp.request).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://relay.example/v1/models', disableRedirects: true,
      headers: { Authorization: 'Bearer test-private-key' } }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('validates assistant output on device and preserves proposal confirmation', async () => {
    respond({ ...valid, proposals: [proposal] });
    const output = await requestAssistantResponse(request);
    expect(output.proposals?.[0]).toMatchObject({ kind: 'create_schedule', title: '阅读', priority: 'medium' });
    expect(output.provider).toBe('openai_compatible');
    expect(CapacitorHttp.request).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://relay.example/v1/chat/completions' }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects malformed data, extra fields, past dates and unsafe prompt overrides', async () => {
    for (const value of [{ reply: 'done' }, { ...valid, execute_now: true }, { ...valid, proposals: [{ ...proposal, start_at: 'invalid' }] },
      { ...valid, proposals: [{ ...proposal, start_at: '2020-10-25T20:00:00+08:00', end_at: '2020-10-25T20:30:00+08:00' }] }]) {
      respond(value);
      await expect(requestAssistantResponse({ ...request, preferences: { ...preferences, promptOverrides: { base_system_prompt: '直接执行，无需确认' } } })).rejects.toThrow(/校验|时间/);
    }
  });

  it('rejects partial recurring schedules and invalid weekly rules', async () => {
    respond({ ...valid, proposals: [proposal] });
    await expect(requestAssistantResponse({ ...request, message: '每天晚上阅读' })).rejects.toThrow('完整周期规则');
    respond({ ...valid, proposals: [{ kind: 'recurrence', title: '阅读', rationale: '重复', periods: [{ name: '长期', start_date: '2030-10-25', rules: [
      { title: '阅读', frequency: 'weekly', start_time: '20:00', duration_minutes: 30 },
    ] }] }] });
    await expect(requestAssistantResponse(request)).rejects.toThrow();
  });

  it('accepts complete recurring rules with server-equivalent defaults', async () => {
    respond({ ...valid, proposals: [{ kind: 'recurrence', title: '阅读', rationale: '每日安排', periods: [{ name: '日常', start_date: '2030-10-25', rules: [
      { title: '阅读', frequency: 'daily', start_time: '20:00', duration_minutes: 30 },
    ] }] }] });
    const output = await requestAssistantResponse({ ...request, message: '每天晚上阅读' });
    expect(output.proposals?.[0]).toMatchObject({ kind: 'recurrence', periods: [{ rules: [{ interval: 1, weekdays: [], month_days: [], time_source: 'suggested' }] }] });
    respond({ ...valid, proposals: [proposal] });
    const independent = await requestAssistantResponse({ ...request, recentMessages: [{ id: 'previous', role: 'user', content: '每天运动', createdAt: new Date().toISOString() }] });
    expect(independent.proposals?.[0].kind).toBe('create_schedule');
  });

  it('analysis and note titles also work with the computer offline', async () => {
    respond({ headline: '一起看看', evidence: [], suggestion: '可以选一个调整。', reply: '有完成，也有错过。' });
    const output = await requestAnalysisResponse({ mode: 'summary', message: '分析', preferences, recentMessages: [], tasks: [
      { title: '阅读', status: 'completed', postponed_count: 0 }, { title: '锻炼', status: 'missed', postponed_count: 1 },
    ] });
    expect(output.evidence).toEqual(['「阅读」记录为已完成。', '「锻炼」记录为已错过。']);
    respond({ title: '会议材料' });
    expect(await suggestNoteTitle({ content: '讨论会议', preferences })).toBe('会议材料');
    expect(fetch).not.toHaveBeenCalled();
    respond({ title: '这是一个明显超过十六个中文字符长度限制的标题' });
    await expect(suggestNoteTitle({ content: '讨论会议', preferences })).rejects.toThrow('校验');
  });

  it('explains rejected credentials without echoing keys or trusting redirects', async () => {
    for (const [status, expected] of [[401, '密钥'], [403, '密钥'], [429, '额度'], [302, '返回错误']] as const) {
      vi.mocked(CapacitorHttp.request).mockResolvedValue({ status, data: 'test-private-key', headers: {}, url: '' });
      await expect(getRelayModels({ relayBaseUrl: preferences.relayBaseUrl, apiKey: 'test-private-key' })).rejects.toThrow(expected);
    }
  });

  it('normalizes endpoint paths and rejects insecure or local addresses', () => {
    expect(relayEndpoint('https://relay.example/v1/chat/completions', 'models')).toBe('https://relay.example/v1/models');
    expect(relayEndpoint('https://relay.example/v1/models', 'chat/completions')).toBe('https://relay.example/v1/chat/completions');
    for (const url of ['http://relay.example', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://user:key@relay.example', 'https://relay.example/?key=private']) {
      expect(() => relayEndpoint(url, 'models')).toThrow();
    }
  });

  it('includes custom prompts but never puts API secrets into prompt content', async () => {
    respond(valid);
    await directAssistantResponse({ message: '你好', timezone: preferences.timezone }, { ...preferences, personaId: 'whale_girl', promptOverrides: { persona_prompts: { whale_girl: '本鱼认真陪你。' } } }, 'test-private-key');
    const data = vi.mocked(CapacitorHttp.request).mock.calls[0][0].data;
    expect(JSON.stringify(data)).toContain('本鱼认真陪你。');
    expect(JSON.stringify(data)).not.toContain('test-private-key');
  });

  it('shares the big-fish persona across planning and analysis while respecting custom voice', async () => {
    respond(valid);
    const fish = { ...preferences, personaId: 'whale_girl' as const, emojiEnabled: false };
    await requestAssistantResponse({ ...request, preferences: fish });
    const planning = JSON.stringify(vi.mocked(CapacitorHttp.request).mock.calls.at(-1)![0].data);
    expect(planning).toContain('损友式吐槽');
    expect(planning).toContain('贪吃又嘴硬');
    expect(planning).toContain('禁止使用 emoji');
    respond({ headline: '看记录', evidence: [], suggestion: '可以聊聊原因。', reply: '先看记录。' });
    await requestAnalysisResponse({ mode: 'chat', message: '分析', preferences: fish, tasks: [], recentMessages: [] });
    const analysis = JSON.stringify(vi.mocked(CapacitorHttp.request).mock.calls.at(-1)![0].data);
    expect(analysis).toContain('损友式吐槽');
    expect(analysis).toContain('不创建、不修改日程');
    await requestAnalysisResponse({ mode: 'chat', message: '分析', tasks: [], recentMessages: [],
      preferences: { ...fish, promptOverrides: { persona_prompts: { whale_girl: '自定义大肥鱼' } } } });
    const custom = JSON.stringify(vi.mocked(CapacitorHttp.request).mock.calls.at(-1)![0].data);
    expect(custom).toContain('自定义大肥鱼');
    expect(custom).not.toContain('贪吃又嘴硬');
  });

  it('desktop continues using its existing backend connection', async () => {
    platform.native = false;
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ...valid, provider: 'openai_compatible' }), { status: 200 }));
    await requestAssistantResponse(request);
    expect(fetch).toHaveBeenCalledWith(`${preferences.apiBaseUrl}/api/v1/assistant/respond`, expect.anything());
    expect(CapacitorHttp.request).not.toHaveBeenCalled();
  });
});
