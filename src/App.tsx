import React, { Suspense, lazy, useEffect, useState } from 'react';
import { apiRequest, setOnUnauthorized, setSessionToken } from './api/client';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import type { AdminSection, NotificationItem, OwnerProfile } from './types/admin';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ToolsPage = lazy(() => import('./pages/ToolsPage').then((m) => ({ default: m.ToolsPage })));
const CategoriesPage = lazy(() => import('./pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const RatingsPage = lazy(() => import('./pages/RatingsPage').then((m) => ({ default: m.RatingsPage })));
const InboxPage = lazy(() => import('./pages/InboxPage').then((m) => ({ default: m.InboxPage })));
const CmsPage = lazy(() => import('./pages/CmsPage').then((m) => ({ default: m.CmsPage })));
const SeoPage = lazy(() => import('./pages/SeoPage').then((m) => ({ default: m.SeoPage })));
const PublicAuditPage = lazy(() => import('./pages/PublicAuditPage').then((m) => ({ default: m.PublicAuditPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const SecurityPage = lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const IntegrationsPage = lazy(() => import('./pages/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })));
const OperationsPage = lazy(() => import('./pages/OperationsPage').then((m) => ({ default: m.OperationsPage })));
const PublicFeedbackPage = lazy(() => import('./pages/PublicFeedbackPage').then((m) => ({ default: m.PublicFeedbackPage })));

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
    try {
      const res = await apiRequest<{ unreadCount: number; notifications: NotificationItem[] }>(
        '/api/admin/notifications'
      );
      setNotifications(res.notifications);
      setUnreadNotifications(res.unreadCount);
    } catch {
      // Handled gracefully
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
    // Poll every second while the admin tab is visible; pause automatically in background tabs.
    const interval = window.setInterval(refresh, 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner]);

  const handleUpdateNotification = async (id: string, status: 'read' | 'unread' | 'archived') => {
    await apiRequest(`/api/admin/notifications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await fetchNotifications();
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
      onRefreshNotifications={() => void fetchNotifications()}
    >
      <Suspense fallback={<PageLoader />}>
        {section === 'dashboard' && <DashboardPage onNavigate={setSection} />}
        {section === 'tools' && <ToolsPage globalQuery={globalQuery} />}
        {section === 'categories' && <CategoriesPage />}
        {section === 'analytics' && <AnalyticsPage />}
        {section === 'ratings' && <RatingsPage />}
        {section === 'inbox' && <InboxPage />}
        {section === 'cms' && <CmsPage />}
        {section === 'seo' && <SeoPage />}
        {section === 'public-audit' && <PublicAuditPage />}
        {section === 'settings' && <SettingsPage />}
        {section === 'security' && <SecurityPage />}
        {section === 'integrations' && <IntegrationsPage />}
        {section === 'operations' && <OperationsPage globalQuery={globalQuery} onGlobalQueryChange={setGlobalQuery} onNavigate={setSection} />}
      </Suspense>
    </Layout>
  );
}
