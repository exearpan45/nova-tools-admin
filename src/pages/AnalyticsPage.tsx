import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, Users, Activity, MousePointerClick, Eye, TrendingUp, Globe2, Smartphone, Layers3, ExternalLink } from 'lucide-react';
import { apiRequest } from '../api/client';
import { HorizontalBarChart, TrendLineChart } from '../components/Charts';
import type { AnalyticsPayload } from '../types/admin';

const RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
] as const;
type Range = typeof RANGES[number]['id'];

const panel = 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800/90 dark:bg-[#0D1322]';
const fmt = (value: number) => Number(value || 0).toLocaleString();
const percent = (value: number) => `${(Number(value || 0) * 100).toFixed(1)}%`;

function EmptyTable({ message }: { message: string }) {
  return <div className="py-8 text-center text-xs text-slate-500">{message}</div>;
}

function downloadCsv(filename: string, rows: Array<Record<string, string | number>>) {
  if (!rows.length) return;
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const quote = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [headers.map(quote).join(','), ...rows.map((row) => headers.map((header) => quote(row[header])).join(','))].join('\\r\\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
}

export const AnalyticsPage: React.FC = () => {
  const [range, setRange] = useState<Range>('30d');
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [googleOAuth, setGoogleOAuth] = useState<{ configured: boolean; connected: boolean; error: string | null }>({ configured: false, connected: false, error: null });
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<AnalyticsPayload>(`/api/admin/analytics?range=${range}`);
      setData(result);
      setUpdatedAt(new Date());
      if (result.error) setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Google Analytics data.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
    void apiRequest<{ configured: boolean; connected: boolean; error: string | null }>('/api/google/oauth/status')
      .then(setGoogleOAuth)
      .catch((err) => setGoogleOAuth((current) => ({ ...current, error: err instanceof Error ? err.message : 'Unable to check Google authorization.' })));
  }, [load]);

  const reconnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const result = await apiRequest<{ authorizationUrl: string }>('/api/google/oauth/start', { method: 'POST' });
      window.location.assign(result.authorizationUrl);
    } catch (err) {
      setGoogleOAuth((current) => ({ ...current, error: err instanceof Error ? err.message : 'Unable to start Google authorization.' }));
      setConnectingGoogle(false);
    }
  };

  const connected = Boolean(data?.configured && !data.error && data.totals);
  const totals = data?.totals;
  const filteredPages = (data?.topPages || []).filter((item) => item.path.toLowerCase().includes(tableSearch.trim().toLowerCase()));
  const filteredEvents = (data?.events || []).filter((item) => item.name.toLowerCase().includes(tableSearch.trim().toLowerCase()));
  const exportReport = () => {
    if (!data) return;
    const rows: Array<Record<string, string | number>> = [];
    (data.dailySeries || []).forEach((item) => rows.push({ report: 'daily', date: item.date, activeUsers: item.activeUsers, pageViews: item.pageViews, sessions: item.sessions }));
    (data.topPages || []).forEach((item) => rows.push({ report: 'top_pages', path: item.path, pageViews: item.pageViews, activeUsers: item.activeUsers }));
    (data.landingPages || []).forEach((item) => rows.push({ report: 'landing_pages', path: item.path, sessions: item.sessions, activeUsers: item.activeUsers, bounceRate: item.bounceRate }));
    (data.devices || []).forEach((item) => rows.push({ report: 'devices', category: item.category, sessions: item.sessions }));
    (data.sources || []).forEach((item) => rows.push({ report: 'channels', channel: item.channel, sessions: item.sessions }));
    (data.countries || []).forEach((item) => rows.push({ report: 'countries', country: item.country, sessions: item.sessions, users: item.users }));
    (data.events || []).forEach((item) => rows.push({ report: 'events', event: item.name, count: item.count, users: item.users }));
    downloadCsv('nova-ga4-' + range + '-report.csv', rows);
  };
  const metrics = [
    { label: 'Total users', key: 'totalUsers' as const, value: fmt(totals?.totalUsers || 0), icon: Users, note: 'Users in selected period' },
    { label: 'Active users', key: 'activeUsers' as const, value: fmt(totals?.activeUsers || 0), icon: Activity, note: 'Active users in selected period' },
    { label: 'Sessions', key: 'sessions' as const, value: fmt(totals?.sessions || 0), icon: MousePointerClick, note: 'Total sessions' },
    { label: 'Page views', key: 'pageViews' as const, value: fmt(totals?.pageViews || 0), icon: Eye, note: 'Total screen and page views' },
    { label: 'Engagement rate', key: 'engagementRate' as const, value: percent(totals?.engagementRate || 0), icon: TrendingUp, note: 'Engaged sessions / sessions', rate: true },
  ];
  const comparison = (key: 'totalUsers' | 'activeUsers' | 'sessions' | 'pageViews' | 'engagementRate', rate = false) => {
    const previous = data?.previousTotals?.[key];
    const current = totals?.[key];
    if (!data?.comparisonAvailable || previous == null || current == null || previous === 0) return null;
    const change = rate ? (Number(current) - Number(previous)) * 100 : ((Number(current) - Number(previous)) / Number(previous)) * 100;
    return { change, label: `${change > 0 ? '+' : ''}${change.toFixed(1)}% vs previous period` };
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">NOVA Insights</h1>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${connected ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>
              {connected ? 'GA4 CONNECTED' : 'DATA UNAVAILABLE'}
            </span>
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Website traffic, audience behaviour, acquisition channels and content performance from Google Analytics 4.
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            {data?.measurementId ? `Measurement ID: ${data.measurementId}` : 'Google Analytics 4'}{updatedAt ? ` · Updated ${updatedAt.toLocaleTimeString()}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1322]" role="group" aria-label="Analytics date range">
            {RANGES.map((item) => (
              <button key={item.id} type="button" onClick={() => setRange(item.id)} aria-pressed={range === item.id}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${range === item.id ? 'bg-white text-slate-900 shadow-sm dark:bg-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>
                {item.label}
              </button>
            ))}
          </div>
          {connected && <button type="button" onClick={exportReport} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0D1322] dark:hover:bg-slate-800">Export CSV</button>}
          <button type="button" onClick={() => void load()} disabled={loading}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-[#0D1322] dark:hover:bg-slate-800">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div><p className="font-semibold">{connected ? 'Reporting notice' : 'Google Analytics report unavailable'}</p><p className="mt-1 leading-relaxed">{error}</p></div>
        </div>
      )}

      {!connected && !loading && (
        <section className={panel}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
              <div><h2 className="text-sm font-semibold">No report data available</h2><p className="mt-1 text-xs leading-relaxed text-slate-500">{data?.error || error || 'Connect Google Analytics and verify the GA4 property access in Integrations.'}</p>{googleOAuth.error && <p className="mt-1 text-[11px] text-amber-600">{googleOAuth.error}</p>}</div>
            </div>
            <button type="button" onClick={reconnectGoogle} disabled={!googleOAuth.configured || connectingGoogle} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"><ExternalLink className="h-3.5 w-3.5" />{connectingGoogle ? 'Opening Google…' : googleOAuth.connected ? 'Reconnect Google' : 'Connect Google'}</button>
          </div>
        </section>
      )}

      {connected && totals && (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Performance overview</h2><p className="mt-1 text-[11px] text-slate-500">Compared with the immediately preceding period of equal length</p></div><span className="text-[11px] text-slate-500">Selected period: {RANGES.find((item) => item.id === range)?.label}</span></div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {metrics.map(({ label, value, icon: Icon, note }) => (
                <article key={label} className={panel}>
                  <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-500">{label}</span><Icon className="h-4 w-4 shrink-0 text-indigo-400" /></div>
                  <div className="mt-3 break-words font-mono text-2xl font-semibold tabular-nums">{value}</div>
                  <p className="mt-1 text-[10px] text-slate-400">{note}</p>
                  {(() => { const delta = comparison(label === 'Total users' ? 'totalUsers' : label === 'Active users' ? 'activeUsers' : label === 'Sessions' ? 'sessions' : label === 'Page views' ? 'pageViews' : 'engagementRate', label === 'Engagement rate'); return delta ? <p className={`mt-2 text-[10px] font-semibold ${delta.change >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>{delta.label}</p> : <p className="mt-2 text-[10px] text-slate-400">Comparison unavailable</p>; })()}
                </article>
              ))}
            </div>
          </section>

          <section className={panel}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Traffic over time</h2><p className="mt-1 text-[11px] text-slate-500">Daily page views, active users and sessions</p></div><span className="text-[10px] text-slate-400">Daily breakdown</span></div>
            <TrendLineChart data={(data.dailySeries || []).map((day) => ({ label: day.date, primary: day.pageViews, secondary: day.activeUsers }))} primaryLabel="Page views" secondaryLabel="Active users" emptyText="No daily traffic data returned for this period." />
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <article className={panel}>
              <div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">Top pages</h2><p className="mt-1 text-[11px] text-slate-500">Most viewed website routes</p></div><Layers3 className="h-4 w-4 text-indigo-400" /></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2">Page path</th><th className="pb-2 text-right">Views</th><th className="pb-2 text-right">Users</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredPages.map((item) => <tr key={item.path}><td className="max-w-[260px] truncate py-2.5 pr-3 font-mono" title={item.path}>{item.path}</td><td className="py-2.5 text-right font-mono tabular-nums">{fmt(item.pageViews)}</td><td className="py-2.5 text-right font-mono tabular-nums">{fmt(item.activeUsers)}</td></tr>)}</tbody></table>{!data.topPages?.length && <EmptyTable message="No page data available." />}</div>
            </article>
            <article className={panel}>
              <div className="mb-3"><h2 className="text-sm font-semibold">Landing pages</h2><p className="mt-1 text-[11px] text-slate-500">Where sessions begin · tracking parameters excluded</p></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2">Landing page</th><th className="pb-2 text-right">Sessions</th><th className="pb-2 text-right">Bounce</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(data.landingPages || []).map((item) => <tr key={item.path}><td className="max-w-[250px] truncate py-2.5 pr-3 font-mono" title={item.path}>{item.path}</td><td className="py-2.5 text-right font-mono tabular-nums">{fmt(item.sessions)}</td><td className="py-2.5 text-right font-mono tabular-nums">{percent(item.bounceRate)}</td></tr>)}</tbody></table>{!data.landingPages?.length && <EmptyTable message="No landing-page data available." />}</div>
            </article>
          </section>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <article className={panel}><div className="mb-3 flex items-center gap-2"><Smartphone className="h-4 w-4 text-indigo-400"/><h2 className="text-sm font-semibold">Devices</h2></div><HorizontalBarChart rows={(data.devices || []).map((item) => ({ label: item.category, value: item.sessions }))} valueSuffix=" sessions" emptyText="No device data available." /></article>
            <article className={panel}><div className="mb-3 flex items-center gap-2"><MousePointerClick className="h-4 w-4 text-indigo-400"/><h2 className="text-sm font-semibold">Acquisition channels</h2></div><HorizontalBarChart rows={(data.sources || []).map((item) => ({ label: item.channel, value: item.sessions }))} valueSuffix=" sessions" emptyText="No acquisition data available." /></article>
            <article className={panel}><div className="mb-3 flex items-center gap-2"><Globe2 className="h-4 w-4 text-indigo-400"/><h2 className="text-sm font-semibold">Top countries</h2></div><HorizontalBarChart rows={(data.countries || []).map((item) => ({ label: item.country, value: item.sessions, sublabel: `${fmt(item.users)} users` }))} valueSuffix=" sessions" emptyText="No country data available." /></article>
          </section>

          <section className={panel}>
            <div className="mb-3"><h2 className="text-sm font-semibold">Event activity</h2><p className="mt-1 text-[11px] text-slate-500">Events recorded by your GA4 property during the selected period</p></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2">Event name</th><th className="pb-2 text-right">Event count</th><th className="pb-2 text-right">Users</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredEvents.map((item) => <tr key={item.name}><td className="py-2.5 font-mono">{item.name}</td><td className="py-2.5 text-right font-mono tabular-nums">{fmt(item.count)}</td><td className="py-2.5 text-right font-mono tabular-nums">{fmt(item.users)}</td></tr>)}</tbody></table>{!data.events?.length && <EmptyTable message="No events were returned for this period." />}</div>
          </section>

          {data.reportingNote && <p className="text-[11px] leading-relaxed text-slate-400">{data.reportingNote}</p>}
        </>
      )}
    </div>
  );
};
