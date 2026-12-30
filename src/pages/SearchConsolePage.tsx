import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, Search, TrendingUp } from 'lucide-react';
import { apiRequest } from '../api/client';
import { TrendLineChart } from '../components/Charts';

type Range = '7d' | '30d' | '90d';
type Row = { clicks: number; impressions: number; ctr: number; position: number };
type SearchConsolePayload = {
  configured: boolean;
  siteUrl?: string;
  range?: { startDate: string; endDate: string };
  totals?: Row;
  dailySeries?: Array<Row & { date: string }>;
  queries?: Array<Row & { query: string }>;
  pages?: Array<Row & { page: string }>;
  devices?: Array<Row & { device: string }>;
  countries?: Array<Row & { country: string }>;
  reportWarnings?: string[];
  error: string | null;
};
const ranges: Array<{ id: Range; label: string }> = [{ id: '7d', label: '7 days' }, { id: '30d', label: '30 days' }, { id: '90d', label: '90 days' }];
const panel = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800/90 dark:bg-[#0D1322]';
const number = (value: number) => Number(value || 0).toLocaleString();
const rate = (value: number) => (Number(value || 0) * 100).toFixed(1) + '%';

export const SearchConsolePage: React.FC = () => {
  const [range, setRange] = useState<Range>('30d');
  const [data, setData] = useState<SearchConsolePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [googleOAuth, setGoogleOAuth] = useState<{ configured: boolean; connected: boolean; error: string | null }>({ configured: false, connected: false, error: null });
  const [connecting, setConnecting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<SearchConsolePayload>(`/api/admin/search-console?range=${range}`);
      setData(result);
      setUpdatedAt(new Date());
      if (result.error) setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Search Console data.');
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

  const reconnect = async () => {
    setConnecting(true);
    try {
      const result = await apiRequest<{ authorizationUrl: string }>('/api/google/oauth/start', { method: 'POST' });
      window.location.assign(result.authorizationUrl);
    } catch (err) {
      setGoogleOAuth((current) => ({ ...current, error: err instanceof Error ? err.message : 'Unable to start Google authorization.' }));
      setConnecting(false);
    }
  };

  const connected = Boolean(data?.configured && data.totals && !data.error);
  const metrics = [
    { label: 'Search clicks', value: number(data?.totals?.clicks || 0), note: 'Clicks from Google Search', icon: Search },
    { label: 'Impressions', value: number(data?.totals?.impressions || 0), note: 'Times pages appeared in results', icon: TrendingUp },
    { label: 'Average CTR', value: rate(data?.totals?.ctr || 0), note: 'Clicks divided by impressions', icon: CheckCircle2 },
    { label: 'Average position', value: (data?.totals?.position || 0).toFixed(1), note: 'Average search result position', icon: TrendingUp },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold tracking-tight">Search Console</h1><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${connected ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>{connected ? 'CONNECTED' : 'DATA UNAVAILABLE'}</span></div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">Google Search performance for your verified NOVA property: clicks, impressions, queries, pages and average position.</p>
          <p className="mt-1 text-[11px] text-slate-400">{data?.siteUrl || 'Google Search Console'}{updatedAt ? ` · Updated ${updatedAt.toLocaleTimeString()}` : ''}{data?.range ? ` · ${data.range.startDate} – ${data.range.endDate}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1322]" role="group" aria-label="Search Console date range">
            {ranges.map((item) => <button key={item.id} type="button" onClick={() => setRange(item.id)} aria-pressed={range === item.id} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${range === item.id ? 'bg-white text-slate-900 shadow-sm dark:bg-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>{item.label}</button>)}
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-[#0D1322]"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
          <button type="button" onClick={reconnect} disabled={!googleOAuth.configured || connecting} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"><ExternalLink className="h-3.5 w-3.5" />{connecting ? 'Opening Google…' : googleOAuth.connected ? 'Reconnect Google' : 'Connect Google'}</button>
        </div>
      </header>

      {error && <section role="alert" className={panel}><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" /><div className="min-w-0"><h2 className="text-sm font-semibold">Search Console report unavailable</h2><p className="mt-1 break-words text-xs leading-relaxed text-slate-500">{data?.error || error}</p>{googleOAuth.error && <p className="mt-1 text-[11px] text-amber-600">{googleOAuth.error}</p>}<p className="mt-2 text-[11px] text-slate-400">Google Search Console data is commonly delayed by a few days. Reconnect to approve both read-only Google scopes, then verify that this Google account can access the configured property.</p></div></div></section>}

      {loading && !data ? <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[0,1,2,3].map((n) => <div key={n} className={`${panel} h-28 animate-pulse`} />)}</div> : data && connected && (
        <>
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">{metrics.map(({ label, value, note, icon: Icon }) => <article key={label} className={panel}><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-500">{label}</span><Icon className="h-4 w-4 text-indigo-400" /></div><div className="mt-3 break-words font-mono text-2xl font-semibold tabular-nums">{value}</div><p className="mt-1 text-[10px] text-slate-400">{note}</p></article>)}</section>
          <section className={panel}><div className="mb-4"><h2 className="text-sm font-semibold">Search visibility over time</h2><p className="mt-1 text-[11px] text-slate-500">Daily clicks and impressions · latest days may not yet be available</p></div><TrendLineChart data={(data.dailySeries || []).map((day) => ({ label: day.date, primary: day.clicks, secondary: day.impressions }))} primaryLabel="Clicks" secondaryLabel="Impressions" emptyText="No daily Search Console data returned for this period." /></section>
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <article className={panel}><div className="mb-3"><h2 className="text-sm font-semibold">Top search queries</h2><p className="mt-1 text-[11px] text-slate-500">Queries that generated impressions</p></div><div className="overflow-x-auto"><table className="w-full min-w-[460px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2">Query</th><th className="pb-2 text-right">Clicks</th><th className="pb-2 text-right">Impressions</th><th className="pb-2 text-right">CTR</th><th className="pb-2 text-right">Position</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(data.queries || []).map((row) => <tr key={row.query}><td className="max-w-[220px] truncate py-2.5 pr-3">{row.query || '(hidden query)'}</td><td className="py-2.5 text-right font-mono">{number(row.clicks)}</td><td className="py-2.5 text-right font-mono">{number(row.impressions)}</td><td className="py-2.5 text-right font-mono">{rate(row.ctr)}</td><td className="py-2.5 text-right font-mono">{row.position.toFixed(1)}</td></tr>)}</tbody></table>{!data.queries?.length && <p className="py-6 text-center text-xs text-slate-500">No query rows returned for this period.</p>}</div></article>
            <article className={panel}><div className="mb-3"><h2 className="text-sm font-semibold">Top pages from Google Search</h2><p className="mt-1 text-[11px] text-slate-500">Landing pages receiving search traffic</p></div><div className="overflow-x-auto"><table className="w-full min-w-[460px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2">Page</th><th className="pb-2 text-right">Clicks</th><th className="pb-2 text-right">Impressions</th><th className="pb-2 text-right">CTR</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(data.pages || []).map((row) => <tr key={row.page}><td className="max-w-[240px] truncate py-2.5 pr-3" title={row.page}>{row.page.replace(/^https?:\/\/[^/]+/, '') || '/'}</td><td className="py-2.5 text-right font-mono">{number(row.clicks)}</td><td className="py-2.5 text-right font-mono">{number(row.impressions)}</td><td className="py-2.5 text-right font-mono">{rate(row.ctr)}</td></tr>)}</tbody></table>{!data.pages?.length && <p className="py-6 text-center text-xs text-slate-500">No page rows returned for this period.</p>}</div></article>
          </section>
          {!!data.reportWarnings?.length && <section className={panel}><h2 className="text-xs font-semibold">Partial report warnings</h2><ul className="mt-2 space-y-1 text-[11px] text-amber-600">{data.reportWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></section>}
        </>
      )}
      <p className="text-[10px] leading-relaxed text-slate-400">Search Console reports use the latest available data window and can omit anonymized queries or low-volume rows. Average position is an aggregate metric, not a guaranteed ranking for an individual search.</p>
    </div>
  );
};
