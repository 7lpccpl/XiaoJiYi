import { db } from '../db/database';
import type { CalendarBlock } from '../domain/types';
import { useUiStore } from '../state/ui';
import type {
  CalendarProvider,
  ChannelAdapter,
  NotificationMessage,
  NotificationProvider,
} from './index';

export class LocalCalendarProvider implements CalendarProvider {
  async listBetween(start: Date, end: Date): Promise<CalendarBlock[]> {
    return db.calendarBlocks
      .where('startAt')
      .between(start.toISOString(), end.toISOString(), true, false)
      .sortBy('startAt');
  }
}

export class InAppNotificationProvider implements NotificationProvider {
  async notify(message: NotificationMessage): Promise<void> {
    useUiStore.getState().notify(message);
  }
}

export class WebChannelAdapter implements ChannelAdapter {
  async send(content: string): Promise<void> {
    useUiStore.getState().setDraft(content);
  }
}

