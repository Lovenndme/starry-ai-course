import { useEffect, useState } from 'react';
import { NavIcon } from '../assets/icons';

export type SidebarKey = 'course' | 'create' | 'achievement' | 'profile';

const SIDEBAR_COLLAPSED_KEY = 'starry_sidebar_collapsed';

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

/** 全站统一 4 项左导航（2026-12-13 已移除独立「设置」项，切换身份与重置体验并入 09 个人中心）。 */
const ITEMS: { key: SidebarKey; label: string; href: string }[] = [
  { key: 'course', label: '课程', href: '#2' },
  { key: 'create', label: '自由创作', href: '#create' },
  { key: 'achievement', label: '学习成就', href: '#8' },
  { key: 'profile', label: '个人中心', href: '#9' },
];

/** 全站共享左导航：宽 190（可折叠至 76），<=720px 自动收起为悬浮抽屉，彩色微立体图标。 */
export function CourseSidebar({ active, onReselect }: { active: SidebarKey; onReselect?: () => void }) {
  const [collapsed, setCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  useEffect(() => {
    const sync = () => setCollapsed(readSidebarCollapsed());
    window.addEventListener('storage', sync);
    window.addEventListener('starry:sidebar-sync', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('starry:sidebar-sync', sync);
    };
  }, []);

  const toggleCollapsed = () => {
    if (window.matchMedia('(max-width: 720px)').matches) {
      setMobileOpen((v) => !v);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      window.dispatchEvent(new CustomEvent('starry:sidebar-sync'));
    } catch {
      /* ignore */
    }
  };

  return (
    <>
      <button
        type="button"
        className="shell-mobile-drawer-btn"
        aria-expanded={mobileOpen}
        aria-label={mobileOpen ? '收起导航菜单' : '展开导航菜单'}
        onClick={() => setMobileOpen((v) => !v)}
      >
        <span aria-hidden="true">{mobileOpen ? '«' : '>'}</span>
        <span>{mobileOpen ? '收起' : '导航'}</span>
      </button>

      {mobileOpen && (
        <div
          className="shell-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <nav
        className={`shell-sidebar${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-mobile-open' : ''}`}
        aria-label="学生端导航"
      >
        <ul>
          {ITEMS.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className="shell-nav-item"
                aria-current={item.key === active ? 'page' : undefined}
                aria-label={item.label}
                title={collapsed ? item.label : undefined}
                onClick={() => {
                  setMobileOpen(false);
                  if (item.key === active) onReselect?.();
                  else window.location.hash = item.href;
                }}
              >
                <span className="shell-nav-icon">
                  <NavIcon name={item.key} />
                </span>
                <span className="shell-nav-label">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>

        <button
          type="button"
          className="shell-sidebar-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开左侧导航' : '收起左侧导航'}
          title={collapsed ? '展开左侧导航' : '收起左侧导航'}
          onClick={toggleCollapsed}
        >
          <span aria-hidden="true">{collapsed ? '>' : '«'}</span>
          <span>{collapsed ? '展开' : '收起'}</span>
        </button>
      </nav>
    </>
  );
}
