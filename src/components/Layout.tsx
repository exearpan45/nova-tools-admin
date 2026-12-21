import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Command,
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
  BellRing,
  Sun,
  Moon,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Check,
  Archive,
  Workflow,
  RefreshCw,
  CheckCheck,
  AlertTriangle,
  AlertCircle,
  Info,
  UserRound,
  Bug,
  Rocket,
  Mail,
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
  { id: 'control-room', label: 'Master Control Room', icon: Command, group: 'Operations' },
  { id: 'tools', label: 'Tool Catalog', icon: Wrench, group: 'Operations' },
  { id: 'categories', label: 'Categories', icon: Layers, group: 'Operations' },
  { id: 'analytics', label: 'NOVA Insights', icon: BarChart3, group: 'Operations' },
  { id: 'operations', label: 'Operations Centre', icon: Workflow, group: 'Operations' },
  { id: 'notifications', label: 'NOVA Pulse', icon: BellRing, group: 'Operations' },
  { id: 'error-center', label: 'Error & Change Center', icon: Bug, group: 'Operations' },
  { id: 'deployments', label: 'Deployment Monitor', icon: Rocket, group: 'Platform' },
  { id: 'daily-report', label: 'Daily Intelligence Report', icon: Mail, group: 'Platform' },
  { id: 'ratings', label: 'Ratings', icon: Star, group: 'Operations' },
  { id: 'inbox', label: 'Contact Inbox', icon: Inbox, group: 'Content & Growth' },
  { id: 'cms', label: 'Content CMS', icon: FileText, group: 'Content & Growth' },
  { id: 'seo', label: 'SEO & Search', icon: Globe, group: 'Content & Growth' },
  { id: 'public-audit', label: 'Public Site Audit', icon: ShieldAlert, group: 'Platform' },
  { id: 'integrations', label: 'Integrations', icon: Plug, group: 'Platform' },
  { id: 'security', label: 'Security & Logs', icon: ShieldCheck, group: 'Platform' },
  { id: 'settings', label: 'Site Settings', icon: Settings, group: 'Platform' },
  { id: 'profile', label: 'My Profile', icon: UserRound, group: 'Platform' },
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
  onBulkUpdateNotifications: (ids: string[], status: 'read' | 'unread' | 'archived', scope?: 'unread') => Promise<void>;
  notificationError: string | null;
  notificationLastUpdated: string | null;
  notificationRefreshing: boolean;
  onRefreshNotifications: () => void;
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
  onBulkUpdateNotifications,
  notificationError,
  notificationLastUpdated,
  notificationRefreshing,
  onRefreshNotifications,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'archived'>('all');
  const [notifSeverity, setNotifSeverity] = useState<'all' | 'info' | 'warning' | 'error'>('all');
  const [notifType, setNotifType] = useState<'all' | 'feedback' | 'inbox' | 'tools' | 'content' | 'system'>('all');
  const [notifQuery, setNotifQuery] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const notifPanelRef = useRef<HTMLDivElement | null>(null);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    if (!notifOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setNotifOpen(false); };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !notifPanelRef.current?.contains(event.target)) setNotifOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('pointerdown', onPointerDown); };
  }, [notifOpen]);

  const visibleNotifications = useMemo(() => {
    const query = notifQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      const statusMatch = notifFilter === 'all' ? item.status !== 'archived' : item.status === notifFilter;
      const severityMatch = notifSeverity === 'all' || item.severity === notifSeverity;
      const typeMatch = notifType === 'all' || notificationGroup(item.related_type) === notifType;
      const queryMatch = !query || `${item.title} ${item.message} ${item.related_type || ''} ${item.related_id || ''}`.toLowerCase().includes(query);
      return statusMatch && severityMatch && typeMatch && queryMatch;
    }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [notifications, notifFilter, notifSeverity, notifType, notifQuery]);

  const notificationGroup = (type: string | null): Exclude<typeof notifType, 'all'> => {
    const normalized = (type || '').toLowerCase();
    if (['tool_feedback', 'website_feedback', 'tool_rating', 'rating', 'ratings', 'feedback'].includes(normalized)) return 'feedback';
    if (['inbox', 'contact', 'contact_message', 'enquiry'].includes(normalized)) return 'inbox';
    if (['tool', 'tool_registry', 'tool_override', 'catalog', 'tool_error'].includes(normalized)) return 'tools';
    if (['cms', 'content', 'announcement'].includes(normalized)) return 'content';
    return 'system';
  };

  const notificationDestination = (type: string | null): AdminSection | null => {
    if (!type) return null;
    const normalized = type.toLowerCase();
    if (['inbox', 'contact', 'contact_message', 'enquiry'].includes(normalized)) return 'inbox';
    if (['tool_feedback', 'website_feedback', 'tool_rating', 'rating', 'ratings', 'feedback'].includes(normalized)) return 'ratings';
    if (['tool', 'tool_registry', 'tool_override', 'catalog', 'tool_error'].includes(normalized)) return 'tools';
    if (['cms', 'content', 'announcement'].includes(normalized)) return 'cms';
    if (['incident', 'system', 'feature', 'feature_error', 'performance', 'security', 'deployment', 'database', 'integration', 'seo'].includes(normalized)) return 'operations';
    return null;
  };

  const formatNotificationTime = (value: string) => {
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return 'Recently';
    const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
    if (seconds < 60) return 'Just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return new Date(value).toLocaleDateString();
  };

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
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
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
                <section ref={notifPanelRef} role="dialog" aria-label="NOVA Pulse notifications" aria-modal="false" className="nova-pulse-panel absolute right-0 mt-3 w-[min(25rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200/90 dark:border-indigo-400/20 bg-white/95 dark:bg-[#0B1120]/95 shadow-[0_24px_80px_-24px_rgba(0,0,0,.72)] z-50 overflow-hidden backdrop-blur-2xl">
                  <div className="px-4 pt-4 pb-3 border-b border-slate-200 dark:border-white/10 bg-gradient-to-br from-indigo-50/80 via-white/50 to-cyan-50/60 dark:from-indigo-500/10 dark:via-[#0B1120] dark:to-cyan-500/5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="h-9 w-9 rounded-xl bg-indigo-600/10 dark:bg-indigo-400/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center"><Bell className="h-4 w-4" /></span>
                        <div><div className="flex items-center gap-2"><span className="text-sm font-bold tracking-tight">NOVA Pulse</span>{notificationError ? <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-semibold text-rose-600 dark:text-rose-300"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" /> SYNC ISSUE</span> : <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold text-emerald-600 dark:text-emerald-300"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" /> LIVE</span>}</div><p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">Activity monitor · checks every 3 seconds</p></div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={onRefreshNotifications} disabled={notificationRefreshing} aria-label="Refresh notifications" title="Refresh now" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-indigo-600 hover:bg-indigo-500/10 dark:hover:text-indigo-300 transition disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${notificationRefreshing ? 'animate-spin' : ''}`} /></button>
                        <button type="button" onClick={() => setNotifOpen(false)} aria-label="Close notifications" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10 transition"><X className="h-4 w-4" /></button>
                      </div>
                    </div>
                    <div className="relative mt-3"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" /><input type="search" value={notifQuery} onChange={(event) => setNotifQuery(event.target.value)} placeholder="Search notifications..." aria-label="Search notifications" className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white/80 dark:bg-black/20 text-xs outline-none focus:ring-2 focus:ring-indigo-500/30" /></div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[9px]">
                      <span className={notificationError ? 'text-rose-500' : 'text-slate-400'}>{notificationError || (notificationLastUpdated ? `Updated ${formatNotificationTime(notificationLastUpdated)}` : 'Waiting for first sync…')}</span>
                      <span className="text-slate-400">Latest 100 alerts</span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <div className="flex rounded-xl bg-slate-100 dark:bg-black/25 p-1">
                        {(['all', 'unread', 'archived'] as const).map((filter) => <button key={filter} type="button" onClick={() => setNotifFilter(filter)} className={`rounded-lg px-2.5 py-1.5 text-[10px] font-semibold capitalize transition ${notifFilter === filter ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'}`}>{filter === 'unread' ? `Unread ${unreadNotifications > 0 ? `· ${unreadNotifications}` : ''}` : filter}</button>)}
                      </div>
                      <div className="flex items-center gap-1.5"><select value={notifType} onChange={(event) => setNotifType(event.target.value as typeof notifType)} aria-label="Filter notification category" className="h-8 max-w-[6.8rem] rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#10182A] px-2 text-[10px]"><option value="all">All events</option><option value="feedback">Feedback</option><option value="inbox">Inbox</option><option value="tools">Tools</option><option value="content">Content</option><option value="system">System</option></select><select value={notifSeverity} onChange={(event) => setNotifSeverity(event.target.value as typeof notifSeverity)} aria-label="Filter notification severity" className="h-8 max-w-[6.8rem] rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-[#10182A] px-2 text-[10px]"><option value="all">All levels</option><option value="info">Info</option><option value="warning">Warnings</option><option value="error">Errors</option></select></div>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">{visibleNotifications.length} shown · {unreadNotifications} unread</span>
                      <div className="flex items-center gap-3">
                        {unreadNotifications > 0 && notifFilter !== 'archived' && <button type="button" disabled={bulkBusy} onClick={async () => { setBulkBusy(true); try { await onBulkUpdateNotifications([], 'read', 'unread'); } finally { setBulkBusy(false); } }} className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline disabled:opacity-50"><CheckCheck className="h-3 w-3" /> {bulkBusy ? 'Updating…' : 'Mark all read'}</button>}
                        {visibleNotifications.length > 0 && notifFilter !== 'archived' && <button type="button" disabled={bulkBusy} onClick={async () => { setBulkBusy(true); try { await onBulkUpdateNotifications(visibleNotifications.map((n) => n.id), 'archived'); } finally { setBulkBusy(false); } }} className="text-[10px] font-semibold text-slate-500 hover:text-rose-500 disabled:opacity-50">{bulkBusy ? 'Updating…' : 'Archive shown'}</button>}
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[min(65vh,31rem)] overflow-y-auto overscroll-contain">
                    {visibleNotifications.length === 0 ? <div className="px-6 py-10 text-center"><span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 dark:bg-white/5 text-slate-400"><Inbox className="h-5 w-5" /></span><p className="mt-3 text-xs font-semibold">Nothing to show</p><p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{notifQuery ? 'Try a different search.' : notifFilter === 'archived' ? 'Archived alerts will appear here.' : 'New NOVA activity will appear here automatically.'}</p>{(notifQuery || notifSeverity !== 'all' || notifType !== 'all') && <button type="button" onClick={() => { setNotifQuery(''); setNotifSeverity('all'); setNotifType('all'); }} className="mt-3 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Clear filters</button>}</div> : visibleNotifications.map((n) => {
                      const SeverityIcon = n.severity === 'error' ? AlertCircle : n.severity === 'warning' ? AlertTriangle : Info;
                      const severityTone = n.severity === 'error' ? 'text-rose-500 bg-rose-500/10' : n.severity === 'warning' ? 'text-amber-500 bg-amber-500/10' : 'text-sky-500 bg-sky-500/10';
                      return <article key={n.id} className={`nova-pulse-item group border-b border-slate-100 dark:border-white/[0.06] p-3.5 transition-colors hover:bg-slate-50/90 dark:hover:bg-white/[0.035] ${n.status === 'unread' ? 'bg-indigo-50/35 dark:bg-indigo-400/[0.035]' : ''}`}>
                        <div className="flex items-start gap-3"><span className={`mt-0.5 h-8 w-8 shrink-0 rounded-xl flex items-center justify-center ${severityTone}`}><SeverityIcon className="h-4 w-4" /></span><div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2"><p className={`text-xs leading-5 ${n.status === 'unread' ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-600 dark:text-slate-300'}`}>{n.title}</p>{n.status === 'unread' && <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0" aria-label="Unread" />}</div>
                          <p className="mt-1 text-[11px] leading-5 text-slate-600 dark:text-slate-400">{n.message}</p><span className="mt-1 inline-flex rounded-md bg-slate-100 dark:bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{notificationGroup(n.related_type)}</span>
                          <div className="mt-2 flex items-center justify-between gap-2"><span className="text-[9px] text-slate-400" title={new Date(n.created_at).toLocaleString()}>{formatNotificationTime(n.created_at)}</span><div className="flex items-center gap-3 opacity-100 sm:opacity-70 sm:group-hover:opacity-100">{notificationDestination(n.related_type) && <button type="button" onClick={() => { const destination = notificationDestination(n.related_type); if (destination) onNavigate(destination); setNotifOpen(false); if (n.status === 'unread') void onUpdateNotification(n.id, 'read'); }} className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Open</button>}{n.status === 'unread' ? <button type="button" onClick={() => void onUpdateNotification(n.id, 'read')} className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Mark read</button> : n.status === 'read' ? <button type="button" onClick={() => void onUpdateNotification(n.id, 'unread')} className="text-[10px] font-semibold text-slate-500 hover:underline">Mark unread</button> : null}{n.status !== 'archived' ? <button type="button" onClick={() => void onUpdateNotification(n.id, 'archived')} className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-rose-500"><Archive className="h-3 w-3" /> Archive</button> : <button type="button" onClick={() => void onUpdateNotification(n.id, 'unread')} className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Restore</button>}</div></div>
                        </div></div>
                      </article>;
                    })}
                  </div>
                  <div className="border-t border-slate-200 dark:border-white/10 px-4 py-2.5 flex items-center justify-between bg-slate-50/80 dark:bg-white/[0.02]"><span className="text-[9px] text-slate-400">NOVA Pulse · automatic updates while this tab is open</span><button type="button" onClick={() => { setNotifQuery(''); setNotifSeverity('all'); setNotifType('all'); setNotifFilter('all'); }} className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline">Reset view</button></div>
                </section>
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
