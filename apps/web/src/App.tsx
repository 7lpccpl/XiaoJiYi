import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { db, initializeDatabase } from './db/database';
import { isDailyAnalysisDue } from './analytics/daily';
import { AlicePage } from './pages/AlicePage';
import { AnalysisPage } from './pages/AnalysisPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';
import { DebugPage } from './pages/DebugPage';
import { NotesPage } from './pages/NotesPage';
import { InAppNotificationProvider } from './ports/local';
import { ensureRecurrenceOccurrences, markMissedBlocks, recordReminderOnce, updatePreferences } from './db/operations';
import { subscribeToDataChanges } from './services/broadcast';
import { useUiStore } from './state/ui';
import { syncNow } from './services/sync-client';
import { syncNativeReminders } from './services/native-reminders';

function reminderCopy(title: string, personaId: 'alice' | 'whale_girl', leadMinutes: number): { title: string; body: string } {
  if (personaId === 'whale_girl') {
    return {
      title: '大肥鱼提醒你',
      body: `主人，到“${title}”的时间了哦${leadMinutes ? `（提前 ${leadMinutes} 分钟）` : ''}，今天本鱼也会陪你一起加油！`,
    };
  }
  return {
    title: 'Alice 提醒',
    body: `该开始“${title}”了${leadMinutes ? `，提前 ${leadMinutes} 分钟提醒你` : ''}。先做第一步就好。`,
  };
}

export function App() {
  const bumpRefresh = useUiStore((state) => state.bumpRefresh);

  useEffect(() => {
    let disposed = false;
    const notifications = new InAppNotificationProvider();
    async function supervisionCycle() {
      await initializeDatabase();
      if (disposed) return;
      await ensureRecurrenceOccurrences();
      const preferences = await db.preferences.get('default');
      await markMissedBlocks();
      const plannedForNative = await db.calendarBlocks.where('status').equals('planned').toArray();
      try {
        await syncNativeReminders(
          plannedForNative,
          preferences?.personaId ?? 'alice',
          preferences?.reminderMinutesBefore ?? 10,
          preferences?.androidRemindersEnabled !== false,
        );
      } catch {
        // Native notification permission or exact-alarm settings may be unavailable;
        // the in-app reminder loop remains usable as a fallback.
      }
      if (preferences && isDailyAnalysisDue(preferences.analysisLastGeneratedAt, preferences.timezone)) {
        const generatedAt = new Date().toISOString();
        await updatePreferences({ analysisLastGeneratedAt: generatedAt });
        await notifications.notify({
          id: `analysis-${generatedAt.slice(0, 10)}`,
          title: '今晚的执行回顾已准备好',
          body: '打开“分析”查看本地观察；也可以请 Alice 根据记录聊一聊。',
        });
      }
      const missed = await db.calendarBlocks.where('status').equals('missed').toArray();
      let deliveredMissed = 0;
      for (const block of missed) {
        if (!await recordReminderOnce(`missed-${block.id}-${block.startAt}`)) continue;
        await notifications.notify({
          id: `missed-${block.id}-${block.startAt}`,
          blockId: block.id,
          blockStartAt: block.startAt,
          category: 'missed',
          title: '有一项计划错过了',
          body: preferences?.personaId === 'whale_girl'
            ? `主人，“${block.title}”刚刚错过了。别躲，本鱼陪你重新选个更容易开始的时间。`
            : preferences?.missedTaskAction === 'reschedule'
              ? `“${block.title}”没有开始。去“今天”把它重新安排到更容易开始的时间。`
              : `“${block.title}”没有开始。先看看今天还能否完成它。`,
        });
        deliveredMissed += 1;
        if (deliveredMissed >= 3) break;
      }
      const leadMinutes = preferences?.reminderMinutesBefore ?? 10;
      const now = Date.now();
      const upcoming = await db.calendarBlocks
        .where('status')
        .equals('planned')
        .and((block) => {
          const start = new Date(block.startAt).getTime();
          const blockLead = block.reminderOverrideMinutes ?? leadMinutes;
          return blockLead >= 0 && start >= now && start - now <= blockLead * 60_000;
        })
        .toArray();
      let deliveredUpcoming = 0;
      for (const block of upcoming) {
        if (!await recordReminderOnce(`reminder-${block.id}-${block.startAt}`)) continue;
        const blockLead = block.reminderOverrideMinutes ?? leadMinutes;
        const copy = reminderCopy(block.title, preferences?.personaId ?? 'alice', blockLead);
        await notifications.notify({
          id: `reminder-${block.id}-${block.startAt}`,
          blockId: block.id,
          blockStartAt: block.startAt,
          category: 'upcoming',
          title: copy.title,
          body: copy.body,
        });
        deliveredUpcoming += 1;
        if (deliveredUpcoming >= 3) break;
      }
    }
    void supervisionCycle();
    const timer = window.setInterval(() => void supervisionCycle(), 60_000);
    const unsubscribe = subscribeToDataChanges(() => {
      bumpRefresh();
      void supervisionCycle();
    });
    return () => {
      disposed = true;
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [bumpRefresh]);

  useEffect(() => {
    let disposed = false;
    const setSyncStatus = useUiStore.getState().setSyncStatus;
    async function cycle() {
      await initializeDatabase();
      const state = await db.syncState.get('lan-root');
      if (disposed || !state?.enabled || state.locked) return;
      const preferences = await db.preferences.get('default');
      if (!preferences) return;
      try { setSyncStatus(await syncNow(preferences.apiBaseUrl, false, undefined, db, 'lan')); }
      catch (error) { setSyncStatus(error instanceof Error ? error.message : '同步暂时不可用'); }
    }
    void cycle();
    const timer = window.setInterval(() => void cycle(), 60_000);
    window.addEventListener('online', cycle);
    window.addEventListener('focus', cycle);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('online', cycle);
      window.removeEventListener('focus', cycle);
    };
  }, []);

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/today" replace />} />
        <Route path="/today" element={<TodayPage />} />
        <Route path="/alice" element={<AlicePage />} />
        <Route path="/notes" element={<NotesPage />} />
        <Route path="/notes/:noteId" element={<NotesPage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/debug" element={<DebugPage />} />
      </Route>
    </Routes>
  );
}
