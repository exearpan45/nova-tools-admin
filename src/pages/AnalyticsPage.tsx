import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, CheckCircle2, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { HorizontalBarChart, TrendLineChart } from '../components/Charts';
import type { AnalyticsPayload } from '../types/admin';

interface PlatformInsightsPayload {
  generatedAt: string;
  catalog: {
    totalTools: number;
    activeTools: number;
    disabledTools: number;
    totalCategories: number;
  };
  ratings: {
    totalRatings: number;
    averageRating: number | null;
    topRated: Array<{ slug: string; average: number; count: number }>;
  };
  inbox: { unreadCount: number };
  notifications: { unreadCount: number };
  integrations: Array<{
    provider: string;
    label: string;
    status: 'connected' | 'partially_connected' | 'not_configured' | 'permission_denied' | 'temporarily_unavailable';
    lastError: string | null;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    target_type: string;
    target_id: string;
    result: 'success' | 'denied' | 'failed';
    created_at: string;
  }>;
}

const ranges = ['today', '7d', '30d', '90d'] as const;
type Range = typeof ranges[number];

const metricCard = 'rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-4';

export const AnalyticsPage: React.FC = () => {
  const [range, setRange] = useState<Range>('30d');
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [platform, setPlatform] = useState<PlatformInsightsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [platformError, setPlatformError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    setPlatformError(null);

    const [analyticsResult, platformResult] = await Promise.all([
      apiRequest<AnalyticsPayload>(`/api/admin/analytics?range=${range}`)
        .then((value) => ({ value, error: null as string | null }))
        .catch((err) => ({ value: null, error: err instanceof Error ? err.message : 'Unable to fetch website analytics.' })),
      apiRequest<PlatformInsightsPayload>(`/api/admin/dashboard?range=${range}`)
        .then((value) => ({ value, error: null as string | null }))
        .catch((err) => ({ value: null, error: err instanceof Error ? err.message : 'Unable to fetch platform insights.' })),
    ]);

    if (analyticsResult.value) setData(analyticsResult.value);
    else setError(analyticsResult.error || 'Unable to fetch website analytics.');

    if (platformResult.value) setPlatform(platformResult.value);
    else setPlatformError(platformResult.error || 'Unable to fetch platform insights.');

    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, [range]);

  if (loading && !data && !platform) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]" />)}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">NOVA Insights</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Owner-only view of real platform activity and website performance.
            {platform?.generatedAt && <span> · Updated <span className="font-mono tabular-nums">{new Date(platform.generatedAt).toLocaleTimeString()}</span></span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1322]">
            {ranges.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                aria-pressed={range === r}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium ${range === r ? 'bg-white text-slate-900 shadow-xs dark:bg-indigo-600 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}
              >
                {r === 'today' ? 'Today' : r.toUpperCase()}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs dark:border-slate-800 dark:bg-[#0D1322]">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Platform activity</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Live records from the NOVA admin database and public tool registry.</p>
          </div>
          <span className="rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-medium text-slate-500 dark:border-slate-800">Database-backed</span>
        </div>

        {platformError && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
            {platformError}
          </div>
        )}

        {platform && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              <div className={metricCard}>
                <div className="text-xs text-slate-500">Registered tools</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{platform.catalog.totalTools.toLocaleString()}</div>
                <div className="mt-1 text-[11px] text-slate-500">{platform.catalog.activeTools} active · {platform.catalog.disabledTools} disabled</div>
              </div>
              <div className={metricCard}>
                <div className="text-xs text-slate-500">Tool ratings</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{platform.ratings.totalRatings.toLocaleString()}</div>
                <div className="mt-1 text-[11px] text-slate-500">Recorded votes</div>
              </div>
              <div className={metricCard}>
                <div className="text-xs text-slate-500">Average rating</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{platform.ratings.averageRating === null ? '—' : `${platform.ratings.averageRating.toFixed(1)} / 5`}</div>
                <div className="mt-1 text-[11px] text-slate-500">Across sampled tools</div>
              </div>
              <div className={metricCard}>
                <div className="text-xs text-slate-500">Unread inbox</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{platform.inbox.unreadCount.toLocaleString()}</div>
                <div className="mt-1 text-[11px] text-slate-500">Messages awaiting review</div>
              </div>
              <div className={metricCard}>
                <div className="text-xs text-slate-500">Unread alerts</div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{platform.notifications.unreadCount.toLocaleString()}</div>
                <div className="mt-1 text-[11px] text-slate-500">NOVA Pulse notifications</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322] xl:col-span-1">
                <h3 className="mb-4 text-sm font-semibold">Most-rated tools</h3>
                <HorizontalBarChart
                  rows={platform.ratings.topRated.map((item) => ({
                    label: item.slug,
                    value: item.count,
                    sublabel: `${item.average.toFixed(1)}★ average`,
                  }))}
                  valueSuffix=" ratings"
                  emptyText="No tool ratings are available yet."
                />
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                <h3 className="mb-4 text-sm font-semibold">Integration health</h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {platform.integrations.map((item) => (
                    <div key={item.provider} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <span className="min-w-0 truncate font-medium">{item.label}</span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] capitalize text-slate-500">
                        {item.status === 'connected' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : <XCircle className="h-3.5 w-3.5 text-slate-400" />}
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                  {platform.integrations.length === 0 && <p className="py-4 text-xs text-slate-500">No integration status records available.</p>}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                <h3 className="mb-4 text-sm font-semibold">Recent admin activity</h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {platform.recentActivity.slice(0, 6).map((item) => (
                    <div key={item.id} className="space-y-1 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{item.action}</span>
                        <span className={`shrink-0 text-[10px] ${item.result === 'success' ? 'text-emerald-500' : 'text-amber-500'}`}>{item.result}</span>
                      </div>
                      <div className="truncate text-[10px] text-slate-500">{item.target_type} · {item.target_id}</div>
                    </div>
                  ))}
                  {platform.recentActivity.length === 0 && <p className="py-4 text-xs text-slate-500">No admin actions have been recorded yet.</p>}
                </div>
              </section>
            </div>
          </>
        )}
      </section>

      <section className="space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-semibold">Website performance</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Optional Google Analytics 4 reporting · Measurement ID <span className="font-mono">G-X5PB7K7H9N</span></p>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</div>
        )}

        {data && (!data.configured || data.error) && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-slate-400" />
              {data.configured ? 'Google Analytics unavailable' : 'Google Analytics not configured'}
              <span className="text-xs font-normal text-slate-400">· Optional</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{data.error || 'Google Analytics not configured.'} Platform activity above remains available independently.</p>
            <div className="pt-1 font-mono text-xs text-slate-500">Optional server env vars: GA4_PROPERTY_ID, GOOGLE_SERVICE_ACCOUNT_JSON</div>
          </div>
        )}

        {data?.configured && !data.error && data.totals && (
          <>
            {data.reportingNote && <p className="text-xs text-slate-500 dark:text-slate-400">{data.reportingNote}</p>}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {[
                ['Total users', data.totals.totalUsers.toLocaleString()],
                ['Active users', data.totals.activeUsers.toLocaleString()],
                ['Sessions', data.totals.sessions.toLocaleString()],
                ['Page views', data.totals.pageViews.toLocaleString()],
                ['Engagement rate', `${(data.totals.engagementRate * 100).toFixed(1)}%`],
              ].map(([label, value]) => (
                <div key={label} className={metricCard}>
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
              <h3 className="mb-4 text-sm font-semibold">Daily page views & active users</h3>
              <TrendLineChart
                data={(data.dailySeries || []).map((d) => ({ label: d.date, primary: d.pageViews, secondary: d.activeUsers }))}
                primaryLabel="Page Views"
                secondaryLabel="Active Users"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322] lg:col-span-2">
                <h3 className="mb-4 text-sm font-semibold">Popular pages & tool routes</h3>
                <HorizontalBarChart
                  rows={(data.topPages || []).map((item) => ({ label: item.path, value: item.pageViews, sublabel: `${item.activeUsers} users` }))}
                  valueSuffix=" views"
                />
              </div>
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                  <h3 className="mb-4 text-sm font-semibold">Devices</h3>
                  <HorizontalBarChart rows={(data.devices || []).map((item) => ({ label: item.category, value: item.sessions }))} valueSuffix=" sessions" />
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                  <h3 className="mb-4 text-sm font-semibold">Acquisition channels</h3>
                  <HorizontalBarChart rows={(data.sources || []).map((item) => ({ label: item.channel, value: item.sessions }))} valueSuffix=" sessions" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                <h3 className="mb-4 text-sm font-semibold">Top countries</h3>
                <HorizontalBarChart rows={(data.countries || []).map((item) => ({ label: item.country, value: item.sessions, sublabel: `${item.users.toLocaleString()} users` }))} valueSuffix=" sessions" emptyText="No country data available." />
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
                <h3 className="mb-4 text-sm font-semibold">Top landing pages</h3>
                <HorizontalBarChart rows={(data.landingPages || []).map((item) => ({ label: item.path, value: item.sessions, sublabel: `${item.activeUsers.toLocaleString()} users · ${(item.bounceRate * 100).toFixed(1)}% bounce` }))} valueSuffix=" sessions" emptyText="No landing-page data available." />
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322] lg:col-span-2">
                <h3 className="mb-4 text-sm font-semibold">Most-used events</h3>
                <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-slate-500"><tr><th className="py-2">Event name</th><th className="py-2 text-right">Event count</th><th className="py-2 text-right">Users</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(data.events || []).map((item) => <tr key={item.name}><td className="py-2">{item.name}</td><td className="py-2 text-right font-mono tabular-nums">{item.count.toLocaleString()}</td><td className="py-2 text-right font-mono tabular-nums">{item.users.toLocaleString()}</td></tr>)}</tbody></table>{!data.events?.length && <p className="py-3 text-xs text-slate-500">No event data available.</p>}</div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
