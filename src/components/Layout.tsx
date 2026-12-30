import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, Archive, ArrowUpRight, BarChart3, Bell, BellRing, BookOpen,
  Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, Command,
  FileText, Globe2, Inbox, LayoutDashboard, Layers3, LogOut, Menu, Moon,
  PanelLeftClose, PanelLeftOpen, Plug, Rocket, Search, Settings2, Shield,
  ShieldCheck, Sun, Wrench, X, Zap, Bug, UserRound, Workflow, Star,
} from 'lucide-react';
import type { AdminSection, NotificationItem, OwnerProfile } from '../types/admin';

type NavGroup = 'Workspace' | 'Growth & Content' | 'Platform';
type NavItem = {
  id: AdminSection;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  group: NavGroup;
};

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Overview', description: 'Your NOVA ecosystem at a glance', icon: LayoutDashboard, group: 'Workspace' },
  { id: 'control-room', label: 'Command Center', description: 'Central operational controls', icon: Command, group: 'Workspace' },
  { id: 'tools', label: 'Tool Catalog', description: 'Manage the live tool registry', icon: Wrench, group: 'Workspace' },
  { id: 'categories', label: 'Categories', description: 'Organize tool suites', icon: Layers3, group: 'Workspace' },
  { id: 'analytics', label: 'NOVA Insights', description: 'Traffic and usage analytics', icon: BarChart3, group: 'Workspace' },
  { id: 'search-console', label: 'Search Console', description: 'Google search clicks and indexing visibility', icon: Search, group: 'Growth & Content' },
  { id: 'operations', label: 'Operations', description: 'Workflows and system operations', icon: Workflow, group: 'Workspace' },
  { id: 'notifications', label: 'NOVA Pulse', description: 'System notifications and alerts', icon: BellRing, group: 'Workspace' },
  { id: 'error-center', label: 'Error Center', description: 'Errors, changes and incidents', icon: Bug, group: 'Workspace' },
  { id: 'deployments', label: 'Deployments', description: 'Builds and release history', icon: Rocket, group: 'Platform' },
  { id: 'daily-report', label: 'Daily Reports', description: 'Website intelligence reports', icon: BookOpen, group: 'Platform' },
  { id: 'integrations', label: 'Integrations', description: 'Connected services and APIs', icon: Plug, group: 'Platform' },
  { id: 'security', label: 'Security Center', description: 'Access, security and audit logs', icon: ShieldCheck, group: 'Platform' },
  { id: 'public-audit', label: 'Public Site Audit', description: 'Public website checks', icon: Shield, group: 'Platform' },
  { id: 'settings', label: 'Settings', description: 'NOVA configuration', icon: Settings2, group: 'Platform' },
  { id: 'profile', label: 'My Profile', description: 'Your administrator profile', icon: UserRound, group: 'Platform' },
  { id: 'ratings', label: 'Ratings & Feedback', description: 'Community feedback and ratings', icon: Star, group: 'Growth & Content' },
  { id: 'inbox', label: 'Contact Inbox', description: 'Messages and support requests', icon: Inbox, group: 'Growth & Content' },
  { id: 'cms', label: 'Content Studio', description: 'Announcements and changelog', icon: FileText, group: 'Growth & Content' },
  { id: 'seo', label: 'SEO & Search', description: 'Search visibility and metadata', icon: Globe2, group: 'Growth & Content' },
];

const GROUPS: NavGroup[] = ['Workspace', 'Growth & Content', 'Platform'];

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

function relativeTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return 'Recently';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago';
  if (seconds < 86400) return Math.floor(seconds / 3600) + 'h ago';
  return new Date(value).toLocaleDateString();
}

function notificationDestination(type: string | null): AdminSection {
  const value = (type || '').toLowerCase();
  if (['inbox', 'contact', 'contact_message', 'enquiry'].includes(value)) return 'inbox';
  if (['tool_feedback', 'website_feedback', 'tool_rating', 'rating', 'ratings', 'feedback'].includes(value)) return 'ratings';
  if (['tool', 'tool_registry', 'tool_override', 'catalog', 'tool_error'].includes(value)) return 'tools';
  if (['cms', 'content', 'announcement'].includes(value)) return 'cms';
  if (value === 'deployment') return 'deployments';
  if (value === 'seo') return 'seo';
  if (value === 'security') return 'security';
  return 'operations';
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection, onNavigate, owner, onLogout, theme, onToggleTheme,
  globalQuery, onGlobalQueryChange, notifications, unreadNotifications,
  onUpdateNotification, onBulkUpdateNotifications, notificationError,
  notificationLastUpdated, notificationRefreshing, onRefreshNotifications, children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const notificationRef = useRef<HTMLDivElement | null>(null);

  const activeItem = NAV_ITEMS.find((item) => item.id === activeSection) || NAV_ITEMS[0];
  const searchResults = useMemo(() => {
    const query = globalQuery.trim().toLowerCase();
    if (!query) return [];
    return NAV_ITEMS.filter((item) => (item.label + ' ' + item.description + ' ' + item.group).toLowerCase().includes(query)).slice(0, 7);
  }, [globalQuery]);

  const latestNotifications = useMemo(
    () => notifications.filter((item) => item.status !== 'archived').slice(0, 7),
    [notifications],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchRef.current?.focus(), 0);
      }
      if (event.key === 'Escape') {
        setSearchOpen(false);
        setNotificationOpen(false);
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!notificationOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !notificationRef.current?.contains(event.target)) setNotificationOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [notificationOpen]);

  const navigate = (section: AdminSection) => {
    onNavigate(section);
    setMobileOpen(false);
    setSearchOpen(false);
    onGlobalQueryChange('');
  };

  const renderNavigation = (isCollapsed: boolean) => (
    <nav className="nova-nav-scroll" aria-label="Primary administration">
      {GROUPS.map((group) => (
        <section className="nova-nav-group" key={group}>
          {!isCollapsed && <div className="nova-nav-label">{group}</div>}
          {NAV_ITEMS.filter((item) => item.group === group).map((item) => {
            const Icon = item.icon;
            const active = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                title={isCollapsed ? item.label : undefined}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate(item.id)}
                className={'nova-nav-item' + (active ? ' is-active' : '') + (isCollapsed ? ' is-collapsed' : '')}
              >
                <span className="nova-nav-icon"><Icon className="h-[18px] w-[18px]" /></span>
                {!isCollapsed && <><span className="nova-nav-copy"><span>{item.label}</span><small>{item.description}</small></span>{active && <span className="nova-nav-active-dot" />}</>}
              </button>
            );
          })}
        </section>
      ))}
    </nav>
  );

  return (
    <div className="nova-app-shell">
      <aside className={'nova-sidebar' + (collapsed ? ' is-collapsed' : '')}>
        <div className="nova-brand">
          <div className="nova-brand-mark"><Zap className="h-5 w-5" /></div>
          {!collapsed && <div className="nova-brand-copy"><strong>NOVA</strong><span>CONTROL CENTER <b>4.0</b></span></div>}
          <button className="nova-sidebar-toggle" type="button" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
        {!collapsed && <div className="nova-workspace-chip"><span className="nova-workspace-orb" /><span>WORKSPACE</span><span className="nova-workspace-live">OWNER</span></div>}
        {renderNavigation(collapsed)}
        <div className="nova-sidebar-bottom">
          {!collapsed && <div className="nova-sidebar-footnote"><Activity className="h-3.5 w-3.5" /><span>Administrative workspace</span></div>}
          <div className="nova-account">
            <div className="nova-avatar">{(owner.name || owner.email || 'A').trim().charAt(0).toUpperCase()}</div>
            {!collapsed && <div className="nova-account-copy"><strong>{owner.name || 'Administrator'}</strong><span>{owner.email}</span></div>}
            {!collapsed && <button type="button" className="nova-logout" onClick={onLogout} title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>}
          </div>
        </div>
      </aside>

      {mobileOpen && (
        <div className="nova-mobile-backdrop" onClick={() => setMobileOpen(false)}>
          <aside className="nova-mobile-sidebar" onClick={(event) => event.stopPropagation()}>
            <div className="nova-brand">
              <div className="nova-brand-mark"><Zap className="h-5 w-5" /></div>
              <div className="nova-brand-copy"><strong>NOVA</strong><span>CONTROL CENTER <b>4.0</b></span></div>
              <button className="nova-sidebar-toggle" type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X className="h-5 w-5" /></button>
            </div>
            <div className="nova-workspace-chip"><span className="nova-workspace-orb" /><span>WORKSPACE</span><span className="nova-workspace-live">OWNER</span></div>
            {renderNavigation(false)}
            <div className="nova-account"><div className="nova-avatar">{(owner.name || owner.email || 'A').trim().charAt(0).toUpperCase()}</div><div className="nova-account-copy"><strong>{owner.name || 'Administrator'}</strong><span>{owner.email}</span></div><button type="button" className="nova-logout" onClick={onLogout} aria-label="Sign out"><LogOut className="h-4 w-4" /></button></div>
          </aside>
        </div>
      )}

      <div className="nova-main-column">
        <header className="nova-topbar">
          <div className="nova-topbar-left">
            <button className="nova-mobile-menu" type="button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu className="h-5 w-5" /></button>
            <div className="nova-breadcrumb"><span>NOVA</span><ChevronRight className="h-3.5 w-3.5" /><strong>{activeItem.label}</strong></div>
          </div>
          <div className="nova-topbar-actions">
            <div className={'nova-search-wrap' + (searchOpen ? ' is-open' : '')}>
              <Search className="nova-search-icon h-4 w-4" />
              <input
                ref={searchRef}
                value={globalQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(event) => onGlobalQueryChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') { setSearchOpen(false); searchRef.current?.blur(); }
                  if (event.key === 'Enter' && searchResults[0]) navigate(searchResults[0].id);
                }}
                placeholder="Search modules..."
                aria-label="Search modules and records"
              />
              {!globalQuery && <kbd>⌘ K</kbd>}
              {searchOpen && globalQuery.trim() && (
                <div className="nova-search-results">
                  {searchResults.length ? searchResults.map((item) => {
                    const Icon = item.icon;
                    return <button type="button" key={item.id} onClick={() => navigate(item.id)}><Icon className="h-4 w-4" /><span><strong>{item.label}</strong><small>{item.description}</small></span><ArrowUpRight className="ml-auto h-3.5 w-3.5" /></button>;
                  }) : <div className="nova-search-empty">No matching admin modules. Your query remains available to supported page search.</div>}
                </div>
              )}
            </div>
            <button type="button" className="nova-icon-button" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle appearance">
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>
            <div className="nova-notification-anchor" ref={notificationRef}>
              <button type="button" className={'nova-icon-button nova-bell-button' + (notificationOpen ? ' is-active' : '')} onClick={() => { setNotificationOpen((value) => !value); setSearchOpen(false); }} aria-label={'Notifications, ' + unreadNotifications + ' unread'}>
                <Bell className="h-[18px] w-[18px]" />
                {unreadNotifications > 0 && <span className="nova-notification-count">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}
              </button>
              {notificationOpen && (
                <div className="nova-notification-popover">
                  <div className="nova-popover-head"><div><strong>Notifications</strong><span>{unreadNotifications} unread updates</span></div><button type="button" onClick={onRefreshNotifications} disabled={notificationRefreshing} aria-label="Refresh notifications"><span className={notificationRefreshing ? 'nova-spin' : ''}>↻</span></button></div>
                  {notificationError && <div className="nova-notification-error">{notificationError}</div>}
                  <div className="nova-notification-list">
                    {latestNotifications.length ? latestNotifications.map((item) => (
                      <div className={'nova-notification-item' + (item.status === 'unread' ? ' is-unread' : '')} key={item.id}>
                        <button type="button" className="nova-notification-main" onClick={() => { void onUpdateNotification(item.id, 'read'); navigate(notificationDestination(item.related_type)); }}>
                          <span className={'nova-notification-dot ' + item.severity} />
                          <span className="nova-notification-copy"><strong>{item.title}</strong><small>{item.message}</small><em>{relativeTime(item.created_at)}</em></span>
                        </button>
                        {item.status === 'unread' && <button type="button" className="nova-notification-action" onClick={() => void onUpdateNotification(item.id, 'read')} aria-label="Mark as read"><Check className="h-3.5 w-3.5" /></button>}
                        <button type="button" className="nova-notification-action" onClick={() => void onUpdateNotification(item.id, 'archived')} aria-label="Archive notification"><Archive className="h-3.5 w-3.5" /></button>
                      </div>
                    )) : <div className="nova-notification-empty"><BellRing className="h-5 w-5" /><strong>You're all caught up</strong><span>New system updates will appear here.</span></div>}
                  </div>
                  <div className="nova-popover-foot"><span>{notificationLastUpdated ? 'Synced ' + relativeTime(notificationLastUpdated) : 'Notification feed'}</span><button type="button" onClick={() => { void onBulkUpdateNotifications([], 'read', 'unread'); }}>Mark all read <CheckCheck className="h-3.5 w-3.5" /></button><button type="button" onClick={() => navigate('notifications')}>Open inbox <ArrowUpRight className="h-3.5 w-3.5" /></button></div>
                </div>
              )}
            </div>
            <div className="nova-topbar-divider" />
            <button type="button" className="nova-profile-trigger" onClick={() => navigate('profile')} title="Open profile">
              <span className="nova-avatar nova-avatar-small">{(owner.name || owner.email || 'A').trim().charAt(0).toUpperCase()}</span>
              <span className="nova-profile-name">{owner.name || 'Admin'}</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>
        <main className="nova-content" onClick={() => { if (searchOpen && !globalQuery.trim()) setSearchOpen(false); }}>
          {children}
        </main>
      </div>
    </div>
  );
};
