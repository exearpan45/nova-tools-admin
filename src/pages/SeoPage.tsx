import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw, Search, MousePointerClick, Eye, TrendingUp, Target } from 'lucide-react';
import { apiRequest } from '../api/client';
import { TrendLineChart, HorizontalBarChart } from '../components/Charts';

interface SeoResponse {
  publicUrl: string;
  sitemapCount: number;
  robotsTxt: string;
  duplicateTitles: Array<{ title: string; slugs: string[] }>;
  missingDescriptions: string[];
  structuredDataDetected: boolean;
  canonicalTagDetected: boolean;
  openGraphDetected: boolean;
  pageReports: Array<{ slug: string; name: string; url: string; seoTitle: string; seoDescription: string; inSitemap: boolean; titleLength: number; descriptionLength: number; hasFaqs: boolean }>;
  searchConsole: {
    configured: boolean; siteUrl: string; error: string | null;
    totals?: { clicks: number; impressions: number; ctr: number; position: number };
    dailySeries?: Array<{ date: string; clicks: number; impressions: number; ctr: number; position: number }>;
    queries?: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
    pages?: Array<{ page: string; clicks: number; impressions: number; ctr: number; position: number }>;
    devices?: Array<{ device: string; clicks: number; impressions: number; ctr: number; position: number }>;
    countries?: Array<{ country: string; clicks: number; impressions: number; ctr: number; position: number }>;
  };
}
const ranges = ['7d', '30d', '90d'] as const;
type Range = typeof ranges[number];
const panel = 'rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322] p-5';
const number = (n: number) => n.toLocaleString();
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

export const SeoPage: React.FC = () => {
  const [data, setData] = useState<SeoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [range, setRange] = useState<Range>('30d');

  const load = async () => {
    setLoading(true); setError(null);
    try { setData(await apiRequest<SeoResponse>(`/api/admin/seo?range=${range}`)); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to load SEO diagnostics.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [range]);

  const filteredPages = (data?.pageReports || []).filter((p) =>
    !query.trim() || p.slug.toLowerCase().includes(query.toLowerCase()) || p.seoTitle.toLowerCase().includes(query.toLowerCase())
  );
  const gsc = data?.searchConsole;
  const totals = gsc?.totals;
  const metricCards = [
    { label: 'Organic clicks', value: number(totals?.clicks || 0), icon: MousePointerClick },
    { label: 'Search impressions', value: number(totals?.impressions || 0), icon: Eye },
    { label: 'Average CTR', value: totals ? pct(totals.ctr) : '—', icon: TrendingUp },
    { label: 'Average position', value: totals ? totals.position.toFixed(1) : '—', icon: Target },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div><h1 className="text-xl font-semibold tracking-tight">SEO & Search Console</h1><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Organic search performance, query intelligence, page rankings and technical SEO checks.</p></div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1322]">
            {ranges.map((r) => <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r} className={`rounded-md px-3 py-1.5 text-xs font-medium ${range === r ? 'bg-white text-slate-900 shadow-sm dark:bg-indigo-600 dark:text-white' : 'text-slate-500'}`}>{r.toUpperCase()}</button>)}
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs inline-flex items-center gap-1.5"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}/> Refresh</button>
        </div>
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{error}</div>}

      {data && <>
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Google Search Console performance</h2><p className="mt-1 text-xs text-slate-500">{gsc?.siteUrl} · Last {range} · Google processing delays may apply</p></div><span className={`rounded-full px-2.5 py-1 text-[10px] ${gsc?.configured && !gsc.error ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>{gsc?.configured && !gsc.error ? 'Live API data' : 'Data unavailable'}</span></div>
          {!gsc?.configured || gsc.error ? <div className={panel}><div className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-amber-500"/>Search Console report unavailable</div><p className="mt-2 text-xs text-slate-500">{gsc?.error || 'Connect Google OAuth and grant Search Console read-only access.'}</p></div> : <>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{metricCards.map(({label,value,icon:Icon}) => <div key={label} className={panel}><div className="flex items-center justify-between text-xs text-slate-500"><span>{label}</span><Icon className="h-4 w-4"/></div><div className="mt-3 font-mono text-2xl font-semibold tabular-nums">{value}</div></div>)}</div>
            <div className={panel}><h3 className="mb-4 text-sm font-semibold">Daily clicks & impressions</h3><TrendLineChart data={(gsc.dailySeries || []).map((d) => ({label:d.date,primary:d.clicks,secondary:d.impressions}))} primaryLabel="Clicks" secondaryLabel="Impressions"/></div>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className={panel}><h3 className="mb-3 text-sm font-semibold">Top search queries</h3><div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead className="text-slate-500"><tr><th className="py-2">Query</th><th className="text-right">Clicks</th><th className="text-right">Impr.</th><th className="text-right">CTR</th><th className="text-right">Pos.</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(gsc.queries || []).map((q) => <tr key={q.query}><td className="py-2 pr-2">{q.query}</td><td className="text-right tabular-nums">{number(q.clicks)}</td><td className="text-right tabular-nums">{number(q.impressions)}</td><td className="text-right tabular-nums">{pct(q.ctr)}</td><td className="text-right tabular-nums">{q.position.toFixed(1)}</td></tr>)}</tbody></table>{!gsc.queries?.length && <p className="py-4 text-center text-xs text-slate-500">No query rows returned for this period.</p>}</div></div>
              <div className={panel}><h3 className="mb-3 text-sm font-semibold">Top pages from Google Search</h3><div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead className="text-slate-500"><tr><th className="py-2">Page</th><th className="text-right">Clicks</th><th className="text-right">Impr.</th><th className="text-right">CTR</th><th className="text-right">Pos.</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{(gsc.pages || []).map((p) => <tr key={p.page}><td className="py-2 pr-2 max-w-[230px] truncate">{p.page.replace(data.publicUrl,'')}</td><td className="text-right tabular-nums">{number(p.clicks)}</td><td className="text-right tabular-nums">{number(p.impressions)}</td><td className="text-right tabular-nums">{pct(p.ctr)}</td><td className="text-right tabular-nums">{p.position.toFixed(1)}</td></tr>)}</tbody></table>{!gsc.pages?.length && <p className="py-4 text-center text-xs text-slate-500">No page rows returned for this period.</p>}</div></div>
              <div className={panel}><h3 className="mb-3 text-sm font-semibold">Search performance by device</h3><HorizontalBarChart rows={(gsc.devices || []).map((d) => ({label:d.device,value:d.clicks,sublabel:`${number(d.impressions)} impressions`}))} valueSuffix=" clicks" emptyText="No device data available."/></div>
              <div className={panel}><h3 className="mb-3 text-sm font-semibold">Top countries</h3><HorizontalBarChart rows={(gsc.countries || []).map((d) => ({label:d.country,value:d.clicks,sublabel:`${number(d.impressions)} impressions · ${pct(d.ctr)} CTR`}))} valueSuffix=" clicks" emptyText="No country data available."/></div>
            </div>
          </>}
        </section>

        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div><h2 className="text-sm font-semibold">Technical SEO health</h2><p className="mt-1 text-xs text-slate-500">Live checks from the public NOVA website snapshot.</p></div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[['Sitemap URLs',number(data.sitemapCount)],['Duplicate titles',number(data.duplicateTitles.length)],['Missing descriptions',number(data.missingDescriptions.length)]].map(([label,value])=><div key={label} className={panel}><div className="text-xs text-slate-500">{label}</div><div className="mt-2 font-mono text-2xl font-semibold">{value}</div></div>)}
            <div className={panel}><div className="space-y-2 text-xs">{[['Canonical tags',data.canonicalTagDetected],['Open Graph',data.openGraphDetected],['Schema.org JSON-LD',data.structuredDataDetected]].map(([label,ok])=><div key={String(label)} className="flex items-center gap-2"><CheckCircle2 className={`h-3.5 w-3.5 ${ok ? 'text-emerald-500':'text-amber-500'}`}/>{label}</div>)}</div></div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4"><div className={panel}><h3 className="mb-3 text-sm font-semibold">robots.txt</h3><pre className="max-h-48 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-[#070B14]">{data.robotsTxt}</pre></div><div className={panel}><h3 className="mb-3 text-sm font-semibold">Search visibility notes</h3><p className="text-xs text-slate-500">Search Console metrics reflect Google's reported organic search performance. Average position is an aggregate and can vary by query, device, country and time.</p><div className="mt-3 text-xs">Site: <span className="font-mono">{data.publicUrl}</span></div></div></div>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800"><h3 className="text-sm font-semibold">Page-level SEO inspection ({filteredPages.length})</h3><div className="relative"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"/><input type="search" value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search route or title..." className="h-9 w-64 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs dark:border-slate-800 dark:bg-[#070B14]"/></div></div><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-slate-500"><tr><th className="px-4 py-3">Route</th><th className="px-4 py-3">SEO title</th><th className="px-4 py-3 text-right">Title / desc</th><th className="px-4 py-3">Sitemap</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredPages.slice(0,50).map((p)=><tr key={p.slug}><td className="px-4 py-2.5 font-mono">/tools/{p.slug}</td><td className="max-w-md truncate px-4 py-2.5">{p.seoTitle}</td><td className="px-4 py-2.5 text-right font-mono">{p.titleLength}c / {p.descriptionLength}c</td><td className="px-4 py-2.5">{p.inSitemap?'Included':'Missing'}</td></tr>)}</tbody></table></div></div>
        </section>
      </>}
    </div>
  );
};
