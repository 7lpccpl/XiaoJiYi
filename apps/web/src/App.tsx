import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { db, initializeDatabase } from './db/database';
import { AlicePage } from './pages/AlicePage';
import { AnalysisPage } from './pages/AnalysisPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';
import { InAppNotificationProvider } from './ports/local';
import { subscribeToDataChanges } from './services/broadcast';
import { useUiStore } from './state/ui';

export function App() {
  const bumpRefresh = useUiStore((state) => state.bumpRefresh);

  useEffect(() => {
    void initializeDatabase().then(async () => {
      const overdue = await db.calendarBlocks
        .where('status')
        .equals('planned')
        .and((block) => new Date(block.startAt).getTime() < Date.now())
        .toArray();
      const notifications = new InAppNotificationProvider();
      for (const block of overdue.slice(0, 3)) {
        await notifications.notify({
          id: `overdue-${block.id}`,
          title: '计划时间已到',
          body: `“${block.title}”还没有开始。可以现在开始，或重新安排。`,
        });
      }
    });
    return subscribeToDataChanges(bumpRefresh);
  }, [bumpRefresh]);

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/today" replace />} />
        <Route path="/today" element={<TodayPage />} />
        <Route path="/alice" element={<AlicePage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Routes>
  );
}

