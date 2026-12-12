import React, { useState } from 'react';
import {
  LayoutDashboard,
  Wrench,
  Layers,
  BarChart3,
  Star,
  Inbox,
  FileText,
  Globe,
  ShieldAlert,
  Settings,
  ShieldCheck,
  Plug,
  Menu,
  X,
  Search,
  Bell,
  Sun,
  Moon,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Check,
  Archive,
  Workflow,
} from 'lucide-react';
import type { AdminSection, NotificationItem, OwnerProfile } from '../types/admin';

interface NavItem {
  id: AdminSection;
  label: string;
  icon: React.FC<{ className?: string }>;
  group: 'Operations' | 'Content & Growth' | 'Platform';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'Operations' },
  { id: 'tools', label: 'Tool Catalog', icon: Wrench, group: 'Operations' },
  { id: 'categories', label: 'Categories', icon: Layers, group: 'Operations' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, group: 'Operations' },
  { id: 'operations', label: 'Operations Centre', icon: Workflow, group: 'Operations' },
  { id: 'ratings', label: 'Ratings', icon: Star, group: 'Operations' },
  { id: 'inbox', label: 'Contact Inbox', icon: Inbox, group: 'Content & Growth' },
  { id: 'cms', label: 'Content CMS', icon: FileText, group: 'Content & Growth' },
  { id: 'seo', label: 'SEO & Search', icon: Globe, group: 'Content & Growth' },
  { id: 'public-audit', label: 'Public Site Audit', icon: ShieldAlert, group: 'Platform' },
  { id: 'integrations', label: 'Integrations', icon: Plug, group: 'Platform' },
  { id: 'security', label: 'Security & Logs', icon: ShieldCheck, group: 'Platform' },
  { id: 'settings', label: 'Site Settings', icon: Settings, group: 'Platform' },
];

interface LayoutProps {
  activeSection: AdminSection;
  onNavigate: (section: AdminSection) => void;
  owner: OwnerProfile;
  onLogout: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  globalQuery: string;
  onGlobalQueryChange: (q: string) => void;
  notifications: NotificationItem[];
  unreadNotifications: number;
  onUpdateNotification: (id: string, status: 'read' | 'unread' | 'archived') => Promise<void>;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  onNavigate,
  owner,
  onLogout,
  theme,
  onToggleTheme,
  globalQuery,
  onGlobalQueryChange,
  notifications,
  unreadNotifications,
  onUpdateNotification,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');
  const [avatarError, setAvatarError] = useState(false);

  const activeItem = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];
  const groups: Array<NavItem['group']> = ['Operations', 'Content & Growth', 'Platform'];

  const handleNavClick = (id: AdminSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary administration">
      {groups.map((group) => (
        <div key={group}>
          {!isCollapsed && (
            <div className="px-3 mb-2 text-xs font-medium text-slate-400 dark:text-slate-500">
              {group}
            </div>
          )}
          <div className="space-y-1">
            {NAV_ITEMS.filter((i) => i.group === group).map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  title={isCollapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 h-10 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="h-dvh min-h-dvh min-w-0 flex overflow-hidden bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex h-dvh sticky top-0 flex-col shrink-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1322] transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
              NC
            </div>
            {!collapsed && (
              <span className="text-sm font-semibold tracking-tight truncate">
                NOVA Control Center
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="h-8 w-8 rounded-md flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(collapsed)}

        <div className="p-3 border-t border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-3 px-2 py-1.5">
            {!avatarError ? (
              <img
                src="/src/assets/images/avatar_owner_arpan_1796559586304.jpg"
                alt={owner.name}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="h-8 w-8 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-indigo-600 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                AG
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{owner.name}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{owner.email}</div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white dark:bg-[#0D1322] border-r border-slate-200 dark:border-slate-800 flex flex-col h-full">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-semibold">NOVA Control Center</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="h-10 w-10 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavLinks(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-dvh overflow-y-auto overscroll-contain">
        <header className="h-16 shrink-0 border-b border-slate-200 dark:border-slate-800/80 bg-white/85 dark:bg-[#0D1322]/85 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">NOVA Control Center / </span>
              <span className="text-slate-900 dark:text-white font-semibold">{activeItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="relative hidden md:block w-60 lg:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={globalQuery}
                onChange={(e) => {
                  onGlobalQueryChange(e.target.value);
                  if (activeSection !== 'operations' && e.target.value.trim().length > 0) {
                    onNavigate('operations');
                  }
                }}
                placeholder="Search tickets, tools, customers, activity..."
                aria-label="Global search"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#070B14] flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400 font-semibold">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-xs font-semibold">NOVA Pulse</span>
                        <p className="mt-0.5 text-[10px] text-slate-500">Live admin activity · refreshes every 15 seconds</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex rounded-lg bg-slate-100 p-1 dark:bg-slate-900">
                        <button type="button" onClick={() => setNotifFilter('all')} className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${notifFilter === 'all' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500'}`}>All</button>
                        <button type="button" onClick={() => setNotifFilter('unread')} className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${notifFilter === 'unread' ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500'}`}>Unread ({unreadNotifications})</button>
                      </div>
                      {unreadNotifications > 0 && (
                        <button type="button" onClick={() => void Promise.all(notifications.filter((n) => n.status === 'unread').map((n) => onUpdateNotification(n.id, 'read')))} className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">Mark all read</button>
                      )}
                    </div>
                  </div>
                  <div className="max-h-[min(70vh,28rem)] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                    {(notifFilter === 'unread' ? notifications.filter((n) => n.status === 'unread') : notifications.filter((n) => n.status !== 'archived')).length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No active administrative notifications.
                      </div>
                    ) : (
                      (notifFilter === 'unread' ? notifications.filter((n) => n.status === 'unread') : notifications.filter((n) => n.status !== 'archived'))
                        .slice(0, 30)
                        .map((n) => (
                          <div key={n.id} className="p-3.5 text-xs space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className={`font-semibold ${n.status === 'unread' ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                                {n.title}
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                                {new Date(n.created_at).toLocaleDateString()}
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-400">{n.message}</p>
                            <div className="flex items-center gap-3 pt-1">
                              {n.status === 'unread' ? (
                                <button
                                  type="button"
                                  onClick={() => onUpdateNotification(n.id, 'read')}
                                  className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                >
                                  <Check className="h-3 w-3" /> Mark read
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onUpdateNotification(n.id, 'unread')}
                                  className="text-slate-500 hover:underline cursor-pointer"
                                >
                                  Mark unread
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onUpdateNotification(n.id, 'archived')}
                                className="inline-flex items-center gap-1 text-slate-500 hover:underline cursor-pointer"
                              >
                                <Archive className="h-3 w-3" /> Archive
                              </button>
                            </div>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#070B14] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#070B14] flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-[calc(100dvh-4rem)] max-w-[1440px] w-full mx-auto px-4 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
};
