import React, { useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2, XCircle, ArrowRight, Wrench, BarChart3, Inbox, Rocket, ShieldCheck, Globe2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import { HorizontalBarChart, TrendLineChart } from '../components/Charts';
import type { AdminSection, AnalyticsPayload, AuditLogEntry, IntegrationState } from '../types/admin';

interface DashboardResponse {
  generatedAt: string;
  dateRange: { range: string; startDate: string; endDate: string };
  catalog: {
    totalTools: number;
    activeTools: number;
    disabledTools: number;
    archivedTools: number;
    totalCategories: number;
    totalGuides: number;
    sitemapUrls: number;
    repoError: string | null;
    categoryDistribution: Array<{ id: string; name: string; accentColor: string; toolCount: number }>;
  };
  ratings: {
    source: string;
    sampledTools: number;
    totalRatings: number;
    averageRating: number | null;
    topRated: Array<{ slug: string; average: number; count: number }>;
  };
  inbox: { unreadCount: number };
  notifications: { unreadCount: number };
  analytics: AnalyticsPayload;
  integrations: IntegrationState[];
  recentActivity: AuditLogEntry[];
}

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
  { id: 'custom', label: 'Custom' },
] as const;

export const DashboardPage: React.FC<{ onNavigate: (s: AdminSection) => void }> = ({ onNavigate }) => {
  const [range, setRange] = useState<string>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ range });
      if (range === 'custom' && customStart && customEnd) {
        params.set('startDate', customStart);
        params.set('endDate', customEnd);
      }
      const res = await apiRequest<DashboardResponse>(`/api/admin/dashboard?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (range !== 'custom' || (customStart && customEnd)) {
      load();
    }
  }, [range, customStart, customEnd]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] animate-pulse" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-[#0D1322] p-6 space-y-3">
        <div className="text-sm font-semibold text-red-600 dark:text-red-400">Unable to load dashboard</div>
        <p className="text-xs text-slate-600 dark:text-slate-400">{error}</p>
        <button
          type="button"
          onClick={load}
          className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const ga4Connected = Boolean(data.analytics?.configured && !data.analytics?.error);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Operational Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live status across exearpan45/Nova-Tools · Updated{' '}
            <span className="font-mono tabular-nums">{new Date(data.generatedAt).toLocaleTimeString()}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800">
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  range === r.id
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Start date"
                className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs font-mono"
              />
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="End date"
                className="h-8 px-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs font-mono"
              />
            </div>
          )}
          <button
            type="button"
            onClick={load}
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <section className="nova-quick-access">
        <div className="nova-quick-heading">
          <div>
            <span>QUICK ACCESS</span>
            <h2>Jump into your workspace</h2>
          </div>
          <p>Shortcuts to the areas you use most</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('tools')}>
            <span className="nova-quick-action-icon violet"><Wrench className="h-4 w-4" /></span>
            <strong>Tool Catalog</strong><small>{data.catalog.activeTools.toLocaleString()} active tools</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('analytics')}>
            <span className="nova-quick-action-icon cyan"><BarChart3 className="h-4 w-4" /></span>
            <strong>Analytics</strong><small>{ga4Connected ? 'Live GA4 reporting' : 'Connect data source'}</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('inbox')}>
            <span className="nova-quick-action-icon amber"><Inbox className="h-4 w-4" /></span>
            <strong>Contact Inbox</strong><small>{data.inbox.unreadCount.toLocaleString()} unread messages</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('deployments')}>
            <span className="nova-quick-action-icon emerald"><Rocket className="h-4 w-4" /></span>
            <strong>Deployments</strong><small>Build and release monitor</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('security')}>
            <span className="nova-quick-action-icon rose"><ShieldCheck className="h-4 w-4" /></span>
            <strong>Security</strong><small>Access and audit activity</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
          <button type="button" className="nova-quick-action" onClick={() => onNavigate('seo')}>
            <span className="nova-quick-action-icon blue"><Globe2 className="h-4 w-4" /></span>
            <strong>SEO & Search</strong><small>{data.catalog.sitemapUrls.toLocaleString()} sitemap URLs</small><ArrowRight className="nova-quick-arrow h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Registered Tools</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.catalog.totalTools}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data.catalog.activeTools} active · {data.catalog.disabledTools} disabled
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tool Suites</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.catalog.totalCategories}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data.catalog.totalGuides} guides · {data.catalog.sitemapUrls} URLs
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Visitors (GA4)</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
            {ga4Connected ? data.analytics.totals?.totalUsers.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {ga4Connected ? `${data.analytics.totals?.activeUsers.toLocaleString()} active` : 'Not configured (optional)'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Page Views</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
            {ga4Connected ? data.analytics.totals?.pageViews.toLocaleString() : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {ga4Connected ? `${data.analytics.totals?.sessions.toLocaleString()} sessions` : 'Optional GA4 Data API'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Sampled Ratings</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
            {data.ratings.averageRating !== null ? `${data.ratings.averageRating} / 5` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data.ratings.totalRatings} votes ({data.ratings.sampledTools} featured)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Unread Inbox</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.inbox.unreadCount}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {data.notifications.unreadCount} unread alerts
          </div>
        </div>
      </div>

      {/* Optional Analytics notice if unconfigured */}
      {!ga4Connected && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Google Analytics not configured <span className="font-normal text-slate-400">· Optional</span>
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {data.analytics.error || 'Optionally set GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON to enable Analytics Data API trends.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('integrations')}
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 hover:underline shrink-0 cursor-pointer"
          >
            View Integrations <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Traffic & Page View Trend</h2>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Open Analytics
            </button>
          </div>
          <TrendLineChart
            data={(data.analytics?.dailySeries || []).map((d) => ({
              label: d.date,
              primary: d.pageViews,
              secondary: d.activeUsers,
            }))}
            primaryLabel="Page Views"
            secondaryLabel="Active Users"
            emptyText="Google Analytics not configured (optional). Metrics appear here when GA4_PROPERTY_ID and GOOGLE_SERVICE_ACCOUNT_JSON are added."
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Tools by Suite ({data.catalog.totalTools} total)</h2>
            <button
              type="button"
              onClick={() => onNavigate('categories')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Manage Suites
            </button>
          </div>
          <HorizontalBarChart
            rows={[...(data.catalog?.categoryDistribution || [])]
              .sort((a, b) => b.toolCount - a.toolCount)
              .slice(0, 8)
              .map((c) => ({
                label: c.name,
                value: c.toolCount,
                color: c.accentColor,
              }))}
            valueSuffix=" tools"
          />
        </div>
      </div>

      {/* Popular Rated Tools + Integration Health + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Live Top Rated Tools</h2>
            <button
              type="button"
              onClick={() => onNavigate('ratings')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              All Ratings
            </button>
          </div>
          <HorizontalBarChart
            rows={(data.ratings?.topRated || []).map((r) => ({
              label: r.slug,
              sublabel: `${r.average.toFixed(1)}★`,
              value: r.count,
              color: '#10b981',
            }))}
            valueSuffix=" votes"
            emptyText="No live votes recorded in sampled tools yet."
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Integration Health</h2>
            <button
              type="button"
              onClick={() => onNavigate('integrations')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Details
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {(data.integrations || []).map((intg) => (
              <div key={intg.provider} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium truncate">{intg.label}</span>
                <span className="inline-flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                  {intg.status === 'connected' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : intg.status === 'partially_connected' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-slate-400" />
                  )}
                  <span className="text-slate-600 dark:text-slate-300">{intg.status.replace(/_/g, ' ')}</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold">Recent Admin Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('security')}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Audit Logs
            </button>
          </div>
          {data.recentActivity.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No administrative actions logged yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {data.recentActivity.slice(0, 6).map((log) => (
                <div key={log.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium font-mono text-slate-800 dark:text-slate-200 truncate">
                      {log.action}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {log.target_type} · {log.target_id} · {log.result}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
