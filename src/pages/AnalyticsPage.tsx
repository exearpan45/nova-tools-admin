import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api/client';
import { HorizontalBarChart, TrendLineChart } from '../components/Charts';
import type { AnalyticsPayload } from '../types/admin';

export const AnalyticsPage: React.FC = () => {
  const [range, setRange] = useState<'today' | '7d' | '30d' | '90d'>('30d');
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AnalyticsPayload>(`/api/admin/analytics?range=${range}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch GA4 analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [range]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Website Analytics (GA4)</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Measurement ID <span className="font-mono">G-X5PB7K7H9N</span> · Server-side Google Analytics Data API
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0D1322] border border-slate-200 dark:border-slate-800">
            {(['today', '7d', '30d', '90d'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  range === r
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {r === 'today' ? 'Today' : r.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={load}
            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {data && (!data.configured || data.error) && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <AlertTriangle className="h-4 w-4 text-slate-400" />
            {data.configured ? 'Google Analytics unavailable' : 'Google Analytics not configured'}
            <span className="text-xs font-normal text-slate-400">· Optional</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {data.error || 'Google Analytics not configured.'} All other NOVA Control Center features remain fully operational.
          </p>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono pt-1">
            Optional server env vars: GA4_PROPERTY_ID, GOOGLE_SERVICE_ACCOUNT_JSON
          </div>
        </div>
      )}

      {data?.configured && !data.error && data.totals && (
        <>
          {data.reportingNote && (
            <p className="text-xs text-slate-500 dark:text-slate-400">{data.reportingNote}</p>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Total Users</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.totals.totalUsers.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Active Users</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.totals.activeUsers.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Sessions</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.totals.sessions.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Page Views</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.totals.pageViews.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Engagement Rate</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
                {(data.totals.engagementRate * 100).toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
            <h2 className="text-sm font-semibold mb-4">Daily Page Views & Active Users</h2>
            <TrendLineChart
              data={(data.dailySeries || []).map((d) => ({
                label: d.date,
                primary: d.pageViews,
                secondary: d.activeUsers,
              }))}
              primaryLabel="Page Views"
              secondaryLabel="Active Users"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
              <h2 className="text-sm font-semibold mb-4">Popular Pages & Tool Routes</h2>
              <HorizontalBarChart
                rows={(data.topPages || []).map((p) => ({
                  label: p.path,
                  value: p.pageViews,
                  sublabel: `${p.activeUsers} users`,
                }))}
                valueSuffix=" views"
              />
            </div>
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
                <h2 className="text-sm font-semibold mb-4">Devices</h2>
                <HorizontalBarChart
                  rows={(data.devices || []).map((d) => ({ label: d.category, value: d.sessions, color: '#06b6d4' }))}
                  valueSuffix=" sessions"
                />
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
                <h2 className="text-sm font-semibold mb-4">Acquisition Channels</h2>
                <HorizontalBarChart
                  rows={(data.sources || []).map((s) => ({ label: s.channel, value: s.sessions, color: '#10b981' }))}
                  valueSuffix=" sessions"
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
