import { create } from 'zustand';

import type { NotificationMessage } from '../ports';

interface UiState {
  assistantDraft: string;
  notifications: NotificationMessage[];
  refreshNonce: number;
  setDraft: (draft: string) => void;
  notify: (message: NotificationMessage) => void;
  dismissNotification: (id: string) => void;
  bumpRefresh: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  assistantDraft: '',
  notifications: [],
  refreshNonce: 0,
  setDraft: (assistantDraft) => set({ assistantDraft }),
  notify: (message) =>
    set((state) => ({ notifications: [...state.notifications.filter((item) => item.id !== message.id), message] })),
  dismissNotification: (id) =>
    set((state) => ({ notifications: state.notifications.filter((item) => item.id !== id) })),
  bumpRefresh: () => set((state) => ({ refreshNonce: state.refreshNonce + 1 })),
}));

