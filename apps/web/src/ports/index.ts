import type { CalendarBlock } from '../domain/types';

export interface SyncResult {
  status: 'disabled' | 'synced' | 'error';
  message: string;
}

export interface SyncProvider {
  readonly name: string;
  push(): Promise<SyncResult>;
  pull(): Promise<SyncResult>;
  getStatus(): Promise<SyncResult>;
}

export class NoSyncProvider implements SyncProvider {
  readonly name = 'local-only';
  async push(): Promise<SyncResult> {
    return { status: 'disabled', message: 'v0.1 仅保存在当前设备。' };
  }
  async pull(): Promise<SyncResult> {
    return this.push();
  }
  async getStatus(): Promise<SyncResult> {
    return this.push();
  }
}

export interface CalendarProvider {
  listBetween(start: Date, end: Date): Promise<CalendarBlock[]>;
}

export interface NotificationMessage {
  id: string;
  title: string;
  body: string;
  actionLabel?: string;
  blockId?: string;
  blockStartAt?: string;
  category?: 'upcoming' | 'missed';
}

export interface NotificationProvider {
  notify(message: NotificationMessage): Promise<void>;
}

export interface ChannelAdapter {
  send(content: string): Promise<void>;
}
