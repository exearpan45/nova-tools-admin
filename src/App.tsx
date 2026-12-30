import React, { Suspense, lazy, useEffect, useState } from 'react';
import { apiRequest, setOnUnauthorized, setSessionToken } from './api/client';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import type { AdminSection, NotificationItem, OwnerProfile } from './types/admin';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ControlRoomPage = lazy(() => import('./pages/ControlRoomPage').then((m) => ({ default: m.ControlRoomPage })));
const ToolsPage = lazy(() => import('./pages/ToolsPage').then((m) => ({ default: m.ToolsPage })));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const SearchConsolePage = lazy(() => import('./pages/SearchConsolePage').then((m) => ({ default: m.SearchConsolePage })));
const RatingsPage = lazy(() => import('./pages/RatingsPage').then((m) => ({ default: m.RatingsPage })));
const InboxPage = lazy(() => import('./pages/InboxPage').then((m) => ({ default: m.InboxPage })));
const CmsPage = lazy(() => import('./pages/CmsPage').then((m) => ({ default: m.CmsPage })));
const SeoPage = lazy(() => import('./pages/SeoPage').then((m) => ({ default: m.SeoPage })));
const PublicAuditPage = lazy(() => import('./pages/PublicAuditPage').then((m) => ({ default: m.PublicAuditPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const SecurityPage = lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })));
const OperationsPage = lazy(() => import('./pages/OperationsPage').then((m) => ({ default: m.OperationsPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const ErrorCenterPage = lazy(() => import('./pages/ErrorCenterPage').then((m) => ({ default: m.ErrorCenterPage })));
const DeploymentMonitorPage = lazy(() => import('./pages/DeploymentMonitorPage').then((m) => ({ default: m.DeploymentMonitorPage })));
const DailyReportPage = lazy(() => import('./pages/DailyReportPage').then((m) => ({ default: m.DailyReportPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const PublicFeedbackPage = lazy(() => import('./pages/PublicFeedbackPage').then((m) => ({ default: m.PublicFeedbackPage })));

class RuntimeErrorBoundary extends React.Component<{ onError: (error: Error, info: React.ErrorInfo) => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { this.props.onError(error, info); }
  render() {
    if (this.state.failed) return (
      <div role="alert" className="m-4 rounded-2xl border border-rose-500/25 bg-rose-500/[.06] p-6">
        <div className="text-sm font-semibold text-rose-500">This section encountered an unexpected error.</div>
        <p className="mt-2 text-xs leading-5 text-slate-500">The issue has been sent to the admin error feed when the connection is available. You can switch to another section or reload this page.</p>
        <button type="button" onClick={() => this.setState({ failed: false })} className="mt-4 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">Try again</button>
      </div>
    );
    return this.props.children;
  }
}

const PageLoader: React.FC = () => (
  <div className="py-20 text-center text-xs text-slate-500 dark:text-slate-400">Loading module...</div>
);

export default function App() {
  const [owner, setOwner] = useState<OwnerProfile | null>(null);
  const [section, setSection] = useState<AdminSection>('dashboard');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [globalQuery, setGlobalQuery] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [notificationLastUpdated, setNotificationLastUpdated] = useState<string | null>(null);
  const [notificationRefreshing, setNotificationRefreshing] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    setOnUnauthorized(() => {
      setOwner(null);
    });
  }, []);

  const fetchNotifications = async () => {
    setNotificationRefreshing(true);
    try {
      const res = await apiRequest<{ unreadCount: number; notifications: NotificationItem[] }>(
        '/api/admin/notifications'
      );
      setNotifications(Array.isArray(res.notifications) ? res.notifications : []);
      setUnreadNotifications(Number.isFinite(res.unreadCount) ? res.unreadCount : 0);
      setNotificationLastUpdated(new Date().toISOString());
      setNotificationError(null);
      return true;
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : 'Unable to sync NOVA Pulse.');
      return false;
    } finally {
      setNotificationRefreshing(false);
    }
  };

  useEffect(() => {
    if (!owner) return;
    let inFlight = false;
    const refresh = () => {
      if (document.visibilityState !== 'visible' || inFlight) return;
      inFlight = true;
      void fetchNotifications().finally(() => { inFlight = false; });
    };
    refresh();
    // Poll at a modest interval; pause automatically in background tabs to avoid noisy API traffic.
    const interval = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner]);

  const handleUpdateNotification = async (id: string, status: 'read' | 'unread' | 'archived') => {
    const previous = notifications;
    const existing = previous.find((item) => item.id === id);
    const next = previous.map((item) => item.id === id ? { ...item, status } : item);
    setNotifications(next);
    const unreadDelta = existing?.status === 'unread' && status !== 'unread' ? -1 : existing && existing.status !== 'unread' && status === 'unread' ? 1 : 0;
    setUnreadNotifications((count) => Math.max(0, count + unreadDelta));
    try {
      await apiRequest(`/api/admin/notifications/${encodeURIComponent(id)}`, {
        method: 'PATCH', body: JSON.stringify({ status }),
      });
      setNotificationError(null);
    } catch (error) {
      setNotifications(previous);
      setUnreadNotifications(previous.filter((item) => item.status === 'unread').length);
      setNotificationError(error instanceof Error ? error.message : 'Unable to update notification.');
    }
  };

  const handleBulkUpdateNotifications = async (ids: string[], status: 'read' | 'unread' | 'archived', scope?: 'unread') => {
    const previous = notifications;
    const shouldUpdate = (item: NotificationItem) => scope === 'unread' ? item.status === 'unread' : ids.includes(item.id);
    const affectedUnread = previous.filter((item) => shouldUpdate(item) && item.status === 'unread').length;
    const affectedRead = previous.filter((item) => shouldUpdate(item) && item.status !== 'unread').length;
    const next = previous.map((item) => shouldUpdate(item) ? { ...item, status } : item);
    setNotifications(next);
    const unreadDelta = status === 'unread' ? affectedRead : -affectedUnread;
    setUnreadNotifications((count) => Math.max(0, count + unreadDelta));
    try {
      await apiRequest('/api/admin/notifications/bulk', {
        method: 'POST', body: JSON.stringify({ ids, status, scope }),
      });
      setNotificationError(null);
      await fetchNotifications();
    } catch (error) {
      setNotifications(previous);
      setUnreadNotifications(previous.filter((item) => item.status === 'unread').length);
      setNotificationError(error instanceof Error ? error.message : 'Unable to update selected notifications.');
    }
  };

  const reportRuntimeError = (error: Error, info: React.ErrorInfo) => {
    void apiRequest('/api/admin/client-errors', {
      method: 'POST',
      body: JSON.stringify({
        name: error.name,
        message: error.message,
        stack: (error.stack || '') + '\n' + (info.componentStack || ''),
        page: window.location.pathname,
      }),
    }).catch(() => {
      // Keep the UI recovery path available even if telemetry is offline.
    });
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network issues on logout
    }
    setSessionToken(null);
    setOwner(null);
  };

  if (window.location.pathname === '/feedback') return <Suspense fallback={<PageLoader />}><PublicFeedbackPage /></Suspense>;

  if (!owner) {
    return (
      <AuthGate
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onAuthenticated={(authenticatedOwner) => setOwner(authenticatedOwner)}
      />
    );
  }

  return (
    <Layout
      activeSection={section}
      onNavigate={setSection}
      owner={owner}
      onLogout={handleLogout}
      theme={theme}
      onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      globalQuery={globalQuery}
      onGlobalQueryChange={setGlobalQuery}
      notifications={notifications}
      unreadNotifications={unreadNotifications}
      onUpdateNotification={handleUpdateNotification}
      onBulkUpdateNotifications={handleBulkUpdateNotifications}
      notificationError={notificationError}
      notificationLastUpdated={notificationLastUpdated}
      notificationRefreshing={notificationRefreshing}
      onRefreshNotifications={() => void fetchNotifications()}
    >
      <RuntimeErrorBoundary onError={reportRuntimeError}>
      <Suspense fallback={<PageLoader />}>
        {section === 'dashboard' && <DashboardPage onNavigate={setSection} />}
        {section === 'control-room' && <ControlRoomPage onNavigate={setSection} />}
        {section === 'tools' && <ToolsPage globalQuery={globalQuery} />}
        {section === 'categories' && <CategoriesPage />}
        {section === 'analytics' && <AnalyticsPage />}
        {section === 'search-console' && <SearchConsolePage />}
        {section === 'ratings' && <RatingsPage />}
        {section === 'inbox' && <InboxPage />}
        {section === 'cms' && <CmsPage />}
        {section === 'seo' && <SeoPage />}
        {section === 'public-audit' && <PublicAuditPage />}
        {section === 'settings' && <SettingsPage />}
        {section === 'security' && <SecurityPage />}
        {section === 'integrations' && <IntegrationsPage />}
        {section === 'operations' && <OperationsPage globalQuery={globalQuery} onGlobalQueryChange={setGlobalQuery} onNavigate={setSection} />}
        {section === 'notifications' && <NotificationsPage notifications={notifications} unreadCount={unreadNotifications} onUpdate={handleUpdateNotification} onBulkUpdate={handleBulkUpdateNotifications} onRefresh={() => void fetchNotifications()} refreshing={notificationRefreshing} error={notificationError} />}
        {section === 'error-center' && <ErrorCenterPage notifications={notifications} onRefresh={() => void fetchNotifications()} refreshing={notificationRefreshing} error={notificationError} />}
        {section === 'deployments' && <DeploymentMonitorPage />}
        {section === 'daily-report' && <DailyReportPage />}
        {section === 'profile' && <ProfilePage />}
      </Suspense>
      </RuntimeErrorBoundary>
    </Layout>
  );
}
