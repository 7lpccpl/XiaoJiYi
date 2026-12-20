import { Capacitor, registerPlugin } from '@capacitor/core';

import type { CalendarBlock, PersonaId } from '../domain/types';

interface NativeReminder {
  id: string;
  title: string;
  body: string;
  atMillis: number;
  route?: string;
}

interface AliceRemindersPlugin {
  checkPermissions(): Promise<{ notifications: string }>;
  requestPermissions(): Promise<{ granted: boolean }>;
  replace(options: { reminders: NativeReminder[] }): Promise<void>;
  clear(): Promise<void>;
}

const plugin = registerPlugin<AliceRemindersPlugin>('AliceReminders');
let lastSignature = '';

export function nativeRemindersAvailable(): boolean {
  return Capacitor.getPlatform() === 'android';
}

export function reminderCopy(block: CalendarBlock, personaId: PersonaId, leadMinutes: number): { title: string; body: string } {
  if (personaId === 'whale_girl') {
    return {
      title: '大肥鱼提醒你',
      body: `主人，到“${block.title}”的时间了哦${leadMinutes ? `（提前 ${leadMinutes} 分钟）` : ''}，今天本鱼也会陪你一起加油！`,
    };
  }
  return {
    title: 'Alice 提醒',
    body: `该开始“${block.title}”了${leadMinutes ? `，提前 ${leadMinutes} 分钟提醒你` : ''}。先做第一步就好。`,
  };
}

export function buildNativeReminders(
  blocks: CalendarBlock[],
  personaId: PersonaId,
  leadMinutes: number,
  now = Date.now(),
): NativeReminder[] {
  const candidates = blocks
    .filter((block) => block.status === 'planned')
    .map((block) => {
      const blockLead = block.reminderOverrideMinutes ?? leadMinutes;
      const startAt = new Date(block.startAt).getTime();
      const requestedAt = startAt - Math.max(0, blockLead) * 60_000;
      const copy = reminderCopy(block, personaId, Math.max(0, blockLead));
      return {
        id: `reminder-${block.id}-${block.startAt}`,
        ...copy,
        atMillis: Math.max(requestedAt, now + 1000),
        route: '/today',
        disabled: blockLead === -1,
        startAt,
      };
    })
    .filter((item) => !item.disabled && item.startAt > now && item.atMillis <= now + 31 * 24 * 60 * 60_000)
    .sort((a, b) => a.atMillis - b.atMillis)
    .slice(0, 200);
  return candidates.map((item) => ({
    id: item.id,
    title: item.title,
    body: item.body,
    atMillis: item.atMillis,
    route: item.route,
  }));
}

export async function requestNativeReminderPermission(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return true;
  let notificationsGranted = (await plugin.checkPermissions()).notifications === 'granted';
  if (!notificationsGranted) notificationsGranted = (await plugin.requestPermissions()).granted;
  // Android 12+ may reserve exact alarms for special use cases. The native
  // plugin falls back to an inexact idle-aware alarm when that permission is
  // unavailable, so it must not prevent a user from adding a reminder.
  return notificationsGranted;
}

export async function syncNativeReminders(
  blocks: CalendarBlock[],
  personaId: PersonaId,
  leadMinutes: number,
  enabled = true,
): Promise<void> {
  if (!nativeRemindersAvailable()) return;
  if (!enabled) {
    if (lastSignature !== 'disabled') {
      await plugin.clear();
      lastSignature = 'disabled';
    }
    return;
  }
  if ((await plugin.checkPermissions()).notifications !== 'granted') return;
  const reminders = buildNativeReminders(blocks, personaId, leadMinutes);
  const signature = JSON.stringify(reminders);
  if (signature === lastSignature) return;
  await plugin.replace({ reminders });
  lastSignature = signature;
}

export function resetNativeReminderSignature(): void {
  lastSignature = '';
}
