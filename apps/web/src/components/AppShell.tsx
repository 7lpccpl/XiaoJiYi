import { BarChart3, CalendarCheck2, MessageCircle, Settings } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';

import { useUiStore } from '../state/ui';

const navItems = [
  { to: '/today', label: '今天', icon: CalendarCheck2 },
  { to: '/alice', label: 'Alice', icon: MessageCircle },
  { to: '/analysis', label: '分析', icon: BarChart3 },
  { to: '/settings', label: '设置', icon: Settings },
];

export function AppShell() {
  const notifications = useUiStore((state) => state.notifications);
  const dismiss = useUiStore((state) => state.dismissNotification);

  return (
    <div className="app-frame">
      <aside className="sidebar" aria-label="主要导航">
        <div className="brand-block">
          <img src="/alice.svg" alt="" className="brand-mark" />
          <div>
            <strong>Alice</strong>
            <span>把意图变成行动</span>
          </div>
        </div>
        <nav className="side-nav">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="local-note">
          <span className="status-dot" />
          <div>
            <strong>本地优先</strong>
            <p>你的日程保存在当前设备</p>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="移动端导航">
        {navItems.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
            <Icon size={20} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="toast-stack" aria-live="polite">
        {notifications.map((notification) => (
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
    </div>
  );
}

