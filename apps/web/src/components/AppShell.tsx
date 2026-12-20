import { useEffect, useRef } from 'react';
import { BarChart3, Bug, CalendarCheck2, MessageCircle, Settings, StickyNote } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { db, defaultPreferences } from '../db/database';
import { isAndroidApp } from '../platform';
import { startBlock } from '../db/operations';
import { useUiStore } from '../state/ui';
import { AppDialog } from './AppDialog';
import { BigFishAvatar } from './BigFish';
import { BigFishThemeContext, bigFishImages } from '../theme';

const baseNavItems = [
  { to: '/today', label: '今天', icon: CalendarCheck2 },
  { to: '/alice', label: 'Alice', icon: MessageCircle },
  { to: '/notes', label: '便签', icon: StickyNote },
  { to: '/analysis', label: '分析', icon: BarChart3 },
  { to: '/settings', label: '设置', icon: Settings },
];

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const notifications = useUiStore((state) => state.notifications);
  const dismiss = useUiStore((state) => state.dismissNotification);
  const syncStatus = useUiStore((state) => state.syncStatus);
  const preferences = useLiveQuery(() => db.preferences.get('default'), []) ?? defaultPreferences;
  const reminder = notifications.find((item) => item.category);
  const bigFish = preferences.personaId === 'whale_girl';
  const assistantName = bigFish ? '大肥鱼' : 'Alice';
  const navItems = preferences.developerModeEnabled
    ? [...baseNavItems, { to: '/debug', label: 'Debug', icon: Bug }]
    : baseNavItems;
  const planningRoute = location.pathname === '/alice';

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <BigFishThemeContext.Provider value={bigFish}><div className={`app-frame${isAndroidApp() ? ' android-app' : ''}${bigFish ? ' big-fish-mode' : ''}${planningRoute ? ' planning-route' : ''}`}>
      <aside className="sidebar" aria-label="主要导航">
        <div className="brand-block">
          {bigFish ? <BigFishAvatar className="brand-mark" /> : <img src="/xiaojiyi.svg" alt="" className="brand-mark" />}
          <div>
            <strong>小记忆</strong>
            <span>把意图变成行动</span>
          </div>
        </div>
        <nav className="side-nav">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon size={19} strokeWidth={1.8} />
              <span>{to === '/alice' ? assistantName : label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="local-note">
          <span className="status-dot" />
          <div>
            <strong>本地优先</strong>
            <p>本机副本 · {syncStatus}</p>
          </div>
        </div>
      </aside>

      <main className="main-content" ref={mainRef}>
        <div className="main-content-inner"><Outlet /></div>
      </main>

      <nav className="bottom-nav" aria-label="移动端导航">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon size={20} strokeWidth={1.8} />
            <span>{to === '/alice' ? assistantName : label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="toast-stack" aria-live="polite">
        {notifications.filter((notification) => !notification.category).map((notification) => (
          <button
            className="toast"
            key={notification.id}
            onClick={() => dismiss(notification.id)}
            type="button"
          >
            <strong>{notification.title}</strong>
            <span>{notification.body}</span>
          </button>
        ))}
      </div>
      {reminder && <AppDialog title={`${assistantName} 提醒`} className="reminder-dialog" onClose={() => dismiss(reminder.id)}>
          {bigFish && reminder.category === 'upcoming' && <img className="big-fish-reminder-art" src={bigFishImages.start} alt="" />}
          <span className="eyebrow">{assistantName} 提醒</span>
          <h3>{reminder.title}</h3>
          <p>{reminder.body}</p>
          <div className="proposal-actions">
            {reminder.category === 'upcoming' && reminder.blockId && <button className="button primary small" type="button" onClick={() => void (async () => {
              try { await startBlock(reminder.blockId!); dismiss(reminder.id); navigate('/today'); }
              catch { dismiss(reminder.id); navigate('/today'); }
            })()}>开始</button>}
            <button className="button secondary small" type="button" onClick={() => {
              dismiss(reminder.id);
              navigate('/today', { state: { focusDate: reminder.blockStartAt } });
            }}>查看日程</button>
            <button className="button ghost small" type="button" onClick={() => dismiss(reminder.id)}>稍后处理</button>
          </div>
      </AppDialog>}
    </div></BigFishThemeContext.Provider>
  );
}
