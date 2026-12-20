import { create } from 'zustand';

import type { NotificationMessage } from '../ports';

const notificationTimers = new Map<string, ReturnType<typeof setTimeout>>();

export interface DebugEvent {
  id: string;
  timestamp: string;
  type: 'request' | 'response' | 'error' | 'system';
  label: string;
  durationMs?: number;
  payload?: unknown;
}

interface UiState {
  assistantDraft: string;
  notifications: NotificationMessage[];
  refreshNonce: number;
  syncStatus: string;
  debugEvents: DebugEvent[];
  setDraft: (draft: string) => void;
  notify: (message: NotificationMessage) => void;
  dismissNotification: (id: string) => void;
  bumpRefresh: () => void;
  setSyncStatus: (status: string) => void;
  addDebugEvent: (event: Omit<DebugEvent, 'id' | 'timestamp'>) => void;
  clearDebugEvents: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  assistantDraft: '',
  notifications: [],
  refreshNonce: 0,
  syncStatus: '仅本机',
  debugEvents: [],
  setDraft: (assistantDraft) => set({ assistantDraft }),
  notify: (message) => {
    const previousTimer = notificationTimers.get(message.id);
    if (previousTimer) clearTimeout(previousTimer);
    set((state) => ({
      notifications: [
        ...state.notifications.filter((item) => item.category || item.id === message.id),
        message,
      ].filter((item, index, items) => items.findIndex((candidate) => candidate.id === item.id) === index),
    }));
    // Reminders require an explicit choice; lightweight status toasts disappear on their own.
    if (!message.category) {
      const timer = setTimeout(() => {
        notificationTimers.delete(message.id);
        set((state) => ({ notifications: state.notifications.filter((item) => item.id !== message.id) }));
      }, 6000);
      notificationTimers.set(message.id, timer);
    }
  },
  dismissNotification: (id) =>
    set((state) => {
      const timer = notificationTimers.get(id);
      if (timer) {
        clearTimeout(timer);
        notificationTimers.delete(id);
      }
      return { notifications: state.notifications.filter((item) => item.id !== id) };
    }),
  bumpRefresh: () => set((state) => ({ refreshNonce: state.refreshNonce + 1 })),
  setSyncStatus: (syncStatus) => set({ syncStatus }),
  addDebugEvent: (event) =>
    set((state) => ({
      debugEvents: [
        ...state.debugEvents,
        { ...event, id: crypto.randomUUID(), timestamp: new Date().toISOString() },
      ].slice(-100),
    })),
  clearDebugEvents: () => set({ debugEvents: [] }),
}));
