import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Search, MousePointerClick, Eye, TrendingUp, Target, Globe2, Smartphone, FileSearch, Download, ShieldCheck, ExternalLink } from 'lucide-react';
import { apiRequest } from '../api/client';
import { TrendLineChart, HorizontalBarChart } from '../components/Charts';

interface SeoAuditHistoryItem {
  id: string;
  actor: string;
  auditedAt: string;
  result: string;
  metadata: { critical?: number; warning?: number; info?: number; pass?: number; httpStatus?: number | null; findings?: number };
  createdAt: string;
}
interface SeoMonitoringIssue {
  id: string; url: string; page: string; severity: 'critical' | 'warning' | 'info';
  category: string; issue: string; why: string; recommendation: string; source: string;
}
interface SeoHttpCheckResult {
  checkedAt: string; checked: number; failed: number; passed: number;
  results: Array<{ url: string; status: number | null; ok: boolean; durationMs: number; finalUrl: string; issue: string | null }>;
  limitations: string[];
}
interface SeoTechnicalCheckResult {
  checkedAt: string; checked: number; pagesWithIssues: number;
  results: Array<{ url: string; status: number | null; durationMs: number; finalUrl: string; title: string; description: string; canonical: string; robots: string; h1Count: number; issues: string[] }>;
  limitations: string[];
}
interface SeoMonitoringHistoryItem { id: string; auditedAt: string; createdAt: string; issueIds: string[]; issueCount: number; criticalCount?: number; warningCount?: number; infoCount?: number; pagesInRegistry: number; }
interface SeoMonitoringResponse {
  auditedAt: string; publicUrl: string; sourceFetchedAt: string; sourceSha: string | null;
  summary: { total: number; critical: number; warning: number; info: number; pagesScanned: number };
  issues: SeoMonitoringIssue[]; limitations: string[];
}
interface UrlInspectionResponse {
  inspectedUrl: string;
  siteUrl: string;
  inspectionResultLink: string | null;
  inspectedAt: string;
  indexStatus: {
    verdict?: string;
    coverageState?: string;
    robotsTxtState?: string;
    indexingState?: string;
    lastCrawlTime?: string;
    pageFetchState?: string;
    googleCanonical?: string;
    userCanonical?: string;
    sitemap?: string[];
    referringUrls?: string[];
  } | null;
  mobileUsability: { verdict?: string; issues?: Array<{ issueType?: string; severity?: string }> } | null;
}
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
  guideReports?: Array<{ slug: string; title: string; description: string; category: string; readTime: string; url: string | null; inSitemap: boolean }>;
  searchConsole: {
    configured: boolean; siteUrl: string; error: string | null;
    totals?: { clicks: number; impressions: number; ctr: number; position: number };
    dailySeries?: Array<{ date: string; clicks: number; impressions: number; ctr: number; position: number }>;
    queries?: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
    pages?: Array<{ page: string; clicks: number; impressions: number; ctr: number; position: number }>;
    devices?: Array<{ device: string; clicks: number; impressions: number; ctr: number; position: number }>;
    countries?: Array<{ country: string; clicks: number; impressions: number; ctr: number; position: number }>;
    reportWarnings?: string[];
  };
}
const ranges = ['7d', '30d', '90d'] as const;
type Range = typeof ranges[number] | 'custom';
const panel = 'min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800/90 dark:bg-[#0D1322]';
const number = (n: number) => Number(n || 0).toLocaleString();
const pct = (n: number) => `${(Number(n || 0) * 100).toFixed(2)}%`;

function exportCsv(filename: string, rows: Array<Record<string, string | number | boolean>>) {
  if (!rows.length) return;
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const csv = [headers.map(cell).join(','), ...rows.map((row) => headers.map((key) => cell(row[key])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
}

export const SeoPage: React.FC = () => {
  const [data, setData] = useState<SeoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [range, setRange] = useState<Range>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [appliedCustomStart, setAppliedCustomStart] = useState('');
  const [appliedCustomEnd, setAppliedCustomEnd] = useState('');
  const [activeTable, setActiveTable] = useState<'queries' | 'pages'>('queries');
  const [inspectionUrl, setInspectionUrl] = useState('');
  const [inspection, setInspection] = useState<UrlInspectionResponse | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [inspectionError, setInspectionError] = useState<string | null>(null);
  const [auditHistory, setAuditHistory] = useState<SeoAuditHistoryItem[]>([]);
  const [auditRunning, setAuditRunning] = useState(false);
  const [auditHistoryError, setAuditHistoryError] = useState<string | null>(null);
  const [monitoring, setMonitoring] = useState<SeoMonitoringResponse | null>(null);
  const [monitoringLoading, setMonitoringLoading] = useState(false);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);
  const [issueFilter, setIssueFilter] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [monitoringHistory, setMonitoringHistory] = useState<SeoMonitoringHistoryItem[]>([]);
  const [httpChecks, setHttpChecks] = useState<SeoHttpCheckResult | null>(null);
  const [httpLoading, setHttpLoading] = useState(false);
  const [httpError, setHttpError] = useState<string | null>(null);
  const [technicalAuditResult, setTechnicalAuditResult] = useState<SeoTechnicalCheckResult | null>(null);
  const [technicalLoading, setTechnicalLoading] = useState(false);
  const [technicalError, setTechnicalError] = useState<string | null>(null);



  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      if (range === 'custom' && (!appliedCustomStart || !appliedCustomEnd || appliedCustomStart > appliedCustomEnd)) {
        setError('Choose a valid custom date range. The start date must not be after the end date.');
        setLoading(false);
        return;
      }
      const params = new URLSearchParams({ range });
      if (range === 'custom') { params.set('startDate', appliedCustomStart); params.set('endDate', appliedCustomEnd); }
      const result = await apiRequest<SeoResponse>(`/api/admin/seo?${params.toString()}`);
      setData(result);
      if (result.searchConsole?.error) setError(result.searchConsole.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load SEO diagnostics.');
    } finally { setLoading(false); }
  }, [range, appliedCustomStart, appliedCustomEnd]);
  useEffect(() => { void load(); }, [load]);
  const loadAuditHistory = useCallback(async () => {
    try {
      const result = await apiRequest<{ items: SeoAuditHistoryItem[] }>('/api/admin/seo/audit-history');
      setAuditHistory(Array.isArray(result.items) ? result.items : []);
      setAuditHistoryError(null);
    } catch (err) {
      setAuditHistoryError(err instanceof Error ? err.message : 'Unable to load audit history.');
    }
  }, []);
  useEffect(() => { void loadAuditHistory(); }, [loadAuditHistory]);
  const runPublicAudit = async () => {
    setAuditRunning(true);
    setAuditHistoryError(null);
    try {
      await apiRequest('/api/admin/audit-public');
      await loadAuditHistory();
    } catch (err) {
      setAuditHistoryError(err instanceof Error ? err.message : 'Public SEO audit failed.');
    } finally {
      setAuditRunning(false);
    }
  };


  const loadMonitoringHistory = useCallback(async () => {
    try {
      const result = await apiRequest<{ items: SeoMonitoringHistoryItem[] }>('/api/admin/seo/monitoring/history');
      setMonitoringHistory(Array.isArray(result.items) ? result.items : []);
    } catch { setMonitoringHistory([]); }
  }, []);
  useEffect(() => { void loadMonitoringHistory(); }, [loadMonitoringHistory]);
  const loadMonitoring = useCallback(async () => {
    setMonitoringLoading(true); setMonitoringError(null);
    try { setMonitoring(await apiRequest<SeoMonitoringResponse>('/api/admin/seo/monitoring')); }
    catch (err) { setMonitoringError(err instanceof Error ? err.message : 'Unable to load SEO monitoring issues.'); }
    finally { setMonitoringLoading(false); }
  }, []);
  useEffect(() => { void loadMonitoring(); }, [loadMonitoring]);
  const runMonitoring = async () => {
    setMonitoringLoading(true); setMonitoringError(null);
    try {
      await apiRequest('/api/admin/seo/monitoring/run', { method: 'POST', body: JSON.stringify({ issues: monitoring?.issues || [] }) });
      setMonitoring(await apiRequest<SeoMonitoringResponse>('/api/admin/seo/monitoring'));
      await loadMonitoringHistory();
    } catch (err) { setMonitoringError(err instanceof Error ? err.message : 'SEO monitoring scan failed.'); }
    finally { setMonitoringLoading(false); }
  };
  const runHttpChecks = async () => {
    setHttpLoading(true); setHttpError(null);
    try { setHttpChecks(await apiRequest<SeoHttpCheckResult>('/api/admin/seo/monitoring/http-check')); }
    catch (err) { setHttpError(err instanceof Error ? err.message : 'Live URL checks failed.'); }
    finally { setHttpLoading(false); }
  };
  const runTechnicalChecks = async () => {
    setTechnicalLoading(true); setTechnicalError(null);
    try { setTechnicalAuditResult(await apiRequest<SeoTechnicalCheckResult>('/api/admin/seo/monitoring/technical-check')); }
    catch (err) { setTechnicalError(err instanceof Error ? err.message : 'Technical SEO checks failed.'); }
    finally { setTechnicalLoading(false); }
  };
  const visibleIssues = (monitoring?.issues || []).filter((item) => issueFilter === 'all' || item.severity === issueFilter);
  const previousIssueIds = new Set(monitoringHistory[0]?.issueIds || []);
  const currentIssueIds = new Set((monitoring?.issues || []).map((item) => item.id));
  const newIssueCount = monitoringHistory.length ? [...currentIssueIds].filter((id) => !previousIssueIds.has(id)).length : 0;
  const resolvedIssueCount = monitoringHistory.length ? [...previousIssueIds].filter((id) => !currentIssueIds.has(id)).length : 0;
  const gsc = data?.searchConsole;
  const totals = gsc?.totals;
  const searchReady = Boolean(gsc?.configured && !gsc.error && totals);
  const filteredQueries = useMemo(() => (gsc?.queries || []).filter((item) => item.query.toLowerCase().includes(filter.trim().toLowerCase())), [gsc?.queries, filter]);
  const filteredSearchPages = useMemo(() => (gsc?.pages || []).filter((item) => item.page.toLowerCase().includes(filter.trim().toLowerCase())), [gsc?.pages, filter]);
  const filteredSeoPages = useMemo(() => (data?.pageReports || []).filter((item) => [item.slug, item.name, item.seoTitle, item.seoDescription].some((value) => value.toLowerCase().includes(filter.trim().toLowerCase()))), [data?.pageReports, filter]);
  const filteredSeoGuides = useMemo(() => (data?.guideReports || []).filter((item) => [item.slug, item.title, item.description, item.category].some((value) => value.toLowerCase().includes(filter.trim().toLowerCase()))), [data?.guideReports, filter]);

  const opportunities = useMemo(() => {
    const pages = gsc?.pages || [];
    const lowCtr = pages.filter((item) => item.impressions >= 10 && item.ctr < 0.02).sort((a, b) => b.impressions - a.impressions).slice(0, 5);
    const ranking = pages.filter((item) => item.impressions >= 5 && item.position >= 11 && item.position <= 30).sort((a, b) => b.impressions - a.impressions).slice(0, 5);
    const metadata = (data?.pageReports || []).filter((item) => !item.seoDescription.trim() || item.titleLength < 20 || item.descriptionLength < 60).slice(0, 5);
    return { lowCtr, ranking, metadata };
  }, [gsc?.pages, data?.pageReports]);

  const metrics = [
    { label: 'Organic clicks', value: number(totals?.clicks || 0), icon: MousePointerClick, hint: 'Visits from Google Search' },
    { label: 'Impressions', value: number(totals?.impressions || 0), icon: Eye, hint: 'Search result appearances' },
    { label: 'Average CTR', value: totals ? pct(totals.ctr) : '—', icon: TrendingUp, hint: 'Clicks divided by impressions' },
    { label: 'Average position', value: totals?.position ? totals.position.toFixed(1) : '—', icon: Target, hint: 'Average search position' },
  ];
  const technicalChecks = [
    { label: 'Canonical tag detected', ok: Boolean(data?.canonicalTagDetected), detail: 'Homepage HTML' },
    { label: 'Open Graph metadata', ok: Boolean(data?.openGraphDetected), detail: 'Social sharing metadata' },
    { label: 'Structured data', ok: Boolean(data?.structuredDataDetected), detail: 'JSON-LD detected in homepage HTML' },
    { label: 'robots.txt available', ok: Boolean(data?.robotsTxt?.trim()), detail: 'Robots directives returned' },
  ];
  const inspectUrl = async () => {
    setInspectionLoading(true);
    setInspectionError(null);
    setInspection(null);
    try {
      const response = await apiRequest<{ ok: boolean; result?: UrlInspectionResponse; error?: string }>('/api/admin/seo/inspect-url', {
        method: 'POST',
        body: JSON.stringify({ url: inspectionUrl.trim() }),
      });
      if (!response.result) throw new Error(response.error || 'Google returned no inspection result.');
      setInspection(response.result);
    } catch (err) {
      setInspectionError(err instanceof Error ? err.message : 'URL inspection failed.');
    } finally {
      setInspectionLoading(false);
    }
  };

  const exportAll = () => {
    if (!data) return;
    const rows: Array<Record<string, string | number | boolean>> = [];
    (gsc?.queries || []).forEach((item) => rows.push({ section: 'search_query', query: item.query, clicks: item.clicks, impressions: item.impressions, ctr: item.ctr, position: item.position }));
    (gsc?.pages || []).forEach((item) => rows.push({ section: 'search_page', page: item.page, clicks: item.clicks, impressions: item.impressions, ctr: item.ctr, position: item.position }));
    (gsc?.devices || []).forEach((item) => rows.push({ section: 'device', device: item.device, clicks: item.clicks, impressions: item.impressions, ctr: item.ctr, position: item.position }));
    (gsc?.countries || []).forEach((item) => rows.push({ section: 'country', country: item.country, clicks: item.clicks, impressions: item.impressions, ctr: item.ctr, position: item.position }));
    (data.pageReports || []).forEach((item) => rows.push({ section: 'technical_seo', slug: item.slug, title: item.seoTitle, titleLength: item.titleLength, descriptionLength: item.descriptionLength, inSitemap: item.inSitemap, hasFaqs: item.hasFaqs }));
    (monitoring?.issues || []).forEach((item) => rows.push({ section: 'seo_issue', id: item.id, page: item.page, url: item.url, severity: item.severity, category: item.category, issue: item.issue, why: item.why, recommendation: item.recommendation, source: item.source }));
    exportCsv(`nova-search-console-${range}.csv`, rows);
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5 sm:space-y-6">
      <header className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold tracking-tight">SEO & Search Console</h1><span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${searchReady ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>{searchReady ? 'SEARCH CONSOLE CONNECTED' : 'SEARCH DATA UNAVAILABLE'}</span></div><p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">Google organic search performance, keyword visibility, page discovery and technical SEO diagnostics for NOVA Tools.</p><p className="mt-1 break-all text-[11px] text-slate-400">Property: {gsc?.siteUrl || data?.publicUrl || 'Not detected'}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0D1322]">{ranges.map((item) => <button key={item} type="button" onClick={() => setRange(item)} aria-pressed={range === item} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${range === item ? 'bg-white text-slate-900 shadow-sm dark:bg-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>{item.toUpperCase()}</button>)}<button type="button" onClick={() => setRange('custom')} aria-pressed={range === 'custom'} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${range === 'custom' ? 'bg-white text-slate-900 shadow-sm dark:bg-indigo-600 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>CUSTOM</button></div>
          {range === 'custom' && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-800"><label className="text-[10px] text-slate-500">From <input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} className="ml-1 h-8 rounded-md border border-slate-200 bg-transparent px-2 text-xs dark:border-slate-700"/></label><label className="text-[10px] text-slate-500">To <input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} className="ml-1 h-8 rounded-md border border-slate-200 bg-transparent px-2 text-xs dark:border-slate-700"/></label><button type="button" onClick={() => { setAppliedCustomStart(customStart); setAppliedCustomEnd(customEnd); }} disabled={loading || !customStart || !customEnd || customStart > customEnd} className="h-8 rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white disabled:opacity-50">Apply</button></div>}
          {data && <button type="button" onClick={exportAll} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-800 dark:bg-[#0D1322]"><Download className="h-3.5 w-3.5"/> Export CSV</button>}
          <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium disabled:opacity-60 dark:border-slate-800 dark:bg-[#0D1322]"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}/> Refresh</button>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/><div className="min-w-0"><p className="font-semibold">Search reporting notice</p><p className="mt-1 break-words leading-relaxed">{error}</p><p className="mt-1 text-[10px] opacity-75">Check OAuth Search Console scope, property access and the exact GSC_SITE_URL in server settings. Never share tokens or client secrets.</p></div></div>}
      {!data && loading && <div className={panel}><div className="h-4 w-44 animate-pulse rounded bg-slate-200 dark:bg-slate-800"/><div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">{[1,2,3,4].map((n)=><div key={n} className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60"/>)}</div></div>}
      {data && <>
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-sm font-semibold">Search performance</h2><p className="mt-1 text-[11px] text-slate-500">{range === 'custom' ? (appliedCustomStart && appliedCustomEnd ? `${appliedCustomStart} to ${appliedCustomEnd}` : 'Choose a date range and apply') : `Last ${range}`} · Google reporting can be delayed by a few days</p></div><span className="text-[10px] text-slate-400">Source: Google Search Console API</span></div>
          {searchReady ? <>
            {!!gsc?.reportWarnings?.length && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200"><p className="font-semibold">Some optional reports could not be loaded</p><ul className="mt-1 list-inside list-disc">{gsc.reportWarnings.map((warning)=><li key={warning} className="break-words">{warning}</li>)}</ul></div>}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{metrics.map(({label,value,icon:Icon,hint})=><article key={label} className={panel}><div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>{label}</span><Icon className="h-4 w-4 shrink-0 text-indigo-400"/></div><div className="mt-3 font-mono text-2xl font-semibold tabular-nums">{value}</div><p className="mt-1 text-[10px] text-slate-400">{hint}</p></article>)}</div>
            <article className={panel}><div className="mb-4"><h3 className="text-sm font-semibold">Daily clicks & impressions</h3><p className="mt-1 text-[11px] text-slate-500">Search traffic trend across the selected period</p></div><TrendLineChart data={(gsc?.dailySeries || []).map((item)=>({label:item.date,primary:item.clicks,secondary:item.impressions}))} primaryLabel="Clicks" secondaryLabel="Impressions" emptyText="Google returned no daily rows for this period."/></article>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <article className={panel}><div className="mb-3 flex items-center gap-2"><Smartphone className="h-4 w-4 text-indigo-400"/><h3 className="text-sm font-semibold">Device performance</h3></div><HorizontalBarChart rows={(gsc?.devices || []).map((item)=>({label:item.device,value:item.clicks,sublabel:`${number(item.impressions)} impressions · ${pct(item.ctr)} CTR`}))} valueSuffix=" clicks" emptyText="No device breakdown returned."/></article>
              <article className={panel}><div className="mb-3 flex items-center gap-2"><Globe2 className="h-4 w-4 text-indigo-400"/><h3 className="text-sm font-semibold">Country performance</h3></div><HorizontalBarChart rows={(gsc?.countries || []).map((item)=>({label:item.country.toUpperCase(),value:item.clicks,sublabel:`${number(item.impressions)} impressions · ${pct(item.ctr)} CTR`}))} valueSuffix=" clicks" emptyText="No country breakdown returned."/></article>
            </div>
            <article className={panel}>
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><h3 className="text-sm font-semibold">Search queries & pages</h3><p className="mt-1 text-[11px] text-slate-500">Filter keyword and URL results; click-through and position are Google aggregates.</p></div><div className="flex flex-wrap items-center gap-2"><div className="flex rounded-lg border border-slate-200 p-1 dark:border-slate-800">{(['queries','pages'] as const).map((item)=><button key={item} type="button" onClick={()=>setActiveTable(item)} aria-pressed={activeTable===item} className={`rounded-md px-3 py-1.5 text-xs ${activeTable===item?'bg-indigo-600 text-white':'text-slate-500'}`}>{item==='queries'?'Queries':'Pages'}</button>)}</div><div className="relative min-w-0 flex-1 md:flex-none"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"/><input type="search" value={filter} onChange={(event)=>setFilter(event.target.value)} placeholder={activeTable==='queries'?'Filter queries...':'Filter URLs...'} className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 md:w-56 dark:border-slate-800 dark:bg-[#080D18]"/></div></div></div>
              <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2 pr-3">{activeTable==='queries'?'Search query':'Page URL'}</th><th className="pb-2 text-right">Clicks</th><th className="pb-2 text-right">Impressions</th><th className="pb-2 text-right">CTR</th><th className="pb-2 text-right">Position</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{activeTable==='queries' ? filteredQueries.map((item)=><tr key={item.query}><td className="max-w-[320px] truncate py-2.5 pr-3" title={item.query}>{item.query}</td><td className="py-2.5 text-right font-mono tabular-nums">{number(item.clicks)}</td><td className="py-2.5 text-right font-mono tabular-nums">{number(item.impressions)}</td><td className="py-2.5 text-right font-mono tabular-nums">{pct(item.ctr)}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.position.toFixed(1)}</td></tr>) : filteredSearchPages.map((item)=><tr key={item.page}><td className="max-w-[320px] truncate py-2.5 pr-3 font-mono" title={item.page}>{item.page.replace(data.publicUrl,'') || '/'}</td><td className="py-2.5 text-right font-mono tabular-nums">{number(item.clicks)}</td><td className="py-2.5 text-right font-mono tabular-nums">{number(item.impressions)}</td><td className="py-2.5 text-right font-mono tabular-nums">{pct(item.ctr)}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.position.toFixed(1)}</td></tr>)}</tbody></table>{(activeTable==='queries'?!filteredQueries.length:!filteredSearchPages.length)&&<div className="py-7 text-center text-xs text-slate-500">{filter?'No results match your filter.':'No rows returned for this period.'}</div>}</div>
            </article>
          </> : <div className={panel}><div className="flex items-start gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500"/><div><h3 className="text-sm font-semibold">Search Console data is not available</h3><p className="mt-1 text-xs leading-relaxed text-slate-500">{gsc?.error || 'The API did not return Search Console data. Confirm the connected Google account has access to this exact property.'}</p><p className="mt-2 text-[11px] text-slate-400">Property URL must match the Search Console property exactly, including https and trailing slash for URL-prefix properties.</p></div></div></div>}
        </section>

        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-sm font-semibold">Technical audit history</h2><p className="mt-1 text-[11px] text-slate-500">Run the existing public-site audit and keep a compact record of its findings in the admin audit log.</p></div><button type="button" onClick={() => void runPublicAudit()} disabled={auditRunning} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${auditRunning ? 'animate-spin' : ''}`}/>{auditRunning ? 'Running audit…' : 'Run public audit'}</button></div>
          {auditHistoryError && <p role="alert" className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-600">{auditHistoryError}</p>}
          <article className={panel}><div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2 pr-3">Audit time</th><th className="pb-2 pr-3">Result</th><th className="pb-2 text-right">Critical</th><th className="pb-2 text-right">Warnings</th><th className="pb-2 text-right">Findings</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{auditHistory.map((item)=><tr key={item.id}><td className="py-2.5 pr-3">{new Date(item.createdAt).toLocaleString()}</td><td className="py-2.5 pr-3"><span className={item.result === 'success' ? 'text-emerald-500' : 'text-rose-500'}>{item.result}</span></td><td className="py-2.5 text-right font-mono tabular-nums">{item.metadata.critical ?? '—'}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.metadata.warning ?? '—'}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.metadata.findings ?? '—'}</td></tr>)}</tbody></table>{!auditHistory.length && <div className="py-7 text-center text-xs text-slate-500">No saved public audits yet. Run an audit to create the first history entry.</div>}</div></article>
        </section>

        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div><h2 className="text-sm font-semibold">Google URL Inspection</h2><p className="mt-1 text-[11px] text-slate-500">Request the latest available inspection result from Google's Search Console URL Inspection API. This does not request indexing or force a recrawl.</p></div>
          <article className={panel}>
            <form onSubmit={(event) => { event.preventDefault(); void inspectUrl(); }} className="flex flex-col gap-2 sm:flex-row">
              <input type="url" required value={inspectionUrl} onChange={(event) => setInspectionUrl(event.target.value)} placeholder="https://nova-tools-dun.vercel.app/tools/..." className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-indigo-500 dark:border-slate-800 dark:bg-[#080D18]"/>
              <button type="submit" disabled={inspectionLoading || !inspectionUrl.trim()} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white disabled:opacity-50"><FileSearch className={`h-3.5 w-3.5 ${inspectionLoading ? 'animate-pulse' : ''}`}/>{inspectionLoading ? 'Inspecting…' : 'Inspect URL'}</button>
            </form>
            {inspectionError && <p role="alert" className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-600">{inspectionError}</p>}
            {inspection && <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><p className="truncate text-xs font-semibold">{inspection.indexStatus?.verdict || 'No verdict returned'}</p><p className="mt-1 truncate text-[10px] text-slate-500">{inspection.inspectedUrl}</p></div>{inspection.inspectionResultLink && <a href={inspection.inspectionResultLink} target="_blank" rel="noreferrer" className="text-[11px] text-indigo-500 hover:underline">Open in Search Console</a>}</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {[
                  ['Coverage', inspection.indexStatus?.coverageState],
                  ['Indexing state', inspection.indexStatus?.indexingState],
                  ['Robots.txt', inspection.indexStatus?.robotsTxtState],
                  ['Page fetch', inspection.indexStatus?.pageFetchState],
                  ['Google canonical', inspection.indexStatus?.googleCanonical],
                  ['User canonical', inspection.indexStatus?.userCanonical],
                  ['Last crawl', inspection.indexStatus?.lastCrawlTime ? new Date(inspection.indexStatus.lastCrawlTime).toLocaleString() : undefined],
                  ['Mobile usability', inspection.mobileUsability?.verdict],
                ].map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border border-slate-100 p-3 dark:border-slate-800"><p className="text-[10px] text-slate-500">{label}</p><p className="mt-1 break-words text-[11px] font-medium">{value || 'Not returned'}</p></div>)}
              </div>
              {!!inspection.indexStatus?.sitemap?.length && <div><p className="text-[10px] font-semibold text-slate-500">Sitemaps</p><ul className="mt-1 space-y-1 text-[10px] text-slate-500">{inspection.indexStatus.sitemap.map((item)=><li key={item} className="break-all">{item}</li>)}</ul></div>}
              <p className="text-[10px] text-slate-400">Inspection result received {new Date(inspection.inspectedAt).toLocaleString()}. Google may return cached inspection data.</p>
            </div>}
          </article>
        </section>

                <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-sm font-semibold">SEO Monitoring 3.0 · Issue Center</h2><p className="mt-1 text-[11px] text-slate-500">Page-level findings from the live tool registry, guide inventory, sitemap and available Search Console data.</p></div>
            <button type="button" onClick={() => void runMonitoring()} disabled={monitoringLoading} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white disabled:opacity-60"><RefreshCw className={monitoringLoading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}/>{monitoringLoading ? "Scanning…" : "Run full scan"}</button></div>
          {monitoringError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-300">{monitoringError}</div>}
          {monitoring && <><div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
            <article className={panel}><p className="text-[11px] text-slate-500">Pages scanned</p><p className="mt-2 font-mono text-2xl font-semibold">{number(monitoring.summary.pagesScanned)}</p></article>
            <article className={panel}><p className="text-[11px] text-slate-500">Total findings</p><p className="mt-2 font-mono text-2xl font-semibold">{number(monitoring.summary.total)}</p></article>
            <article className={panel}><p className="text-[11px] text-slate-500">Critical</p><p className="mt-2 font-mono text-2xl font-semibold text-rose-500">{number(monitoring.summary.critical)}</p></article>
            <article className={panel}><p className="text-[11px] text-slate-500">Warnings</p><p className="mt-2 font-mono text-2xl font-semibold text-amber-500">{number(monitoring.summary.warning)}</p></article>
            <article className={panel}><p className="text-[11px] text-slate-500">Review suggestions</p><p className="mt-2 font-mono text-2xl font-semibold text-indigo-400">{number(monitoring.summary.info)}</p></article></div>
                        <article className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Change since previous scan</h3><p className="mt-1 text-[10px] text-slate-500">Compared by stable issue IDs; first scan establishes the baseline.</p></div><span className="text-[10px] text-slate-400">{monitoringHistory.length} saved scans</span></div>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">New findings</p><p className="mt-1 font-mono text-xl font-semibold text-amber-500">{newIssueCount}</p></div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">No longer detected</p><p className="mt-1 font-mono text-xl font-semibold text-emerald-500">{resolvedIssueCount}</p></div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Current findings</p><p className="mt-1 font-mono text-xl font-semibold">{monitoring.summary.total}</p></div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Saved snapshots</p><p className="mt-1 font-mono text-xl font-semibold">{monitoringHistory.length}</p></div>
              </div>
              {monitoringHistory.length > 0 && <p className="mt-3 text-[10px] text-slate-500">Previous baseline: {new Date(monitoringHistory[0].createdAt).toLocaleString()} · {monitoringHistory[0].issueCount} issue IDs captured ({monitoringHistory[0].criticalCount || 0} critical · {monitoringHistory[0].warningCount || 0} warnings · {monitoringHistory[0].infoCount || 0} info). “No longer detected” means the current scan did not return that signal; it is not a manual resolution confirmation.</p>}
              {!monitoringHistory.length && <p className="mt-3 text-[10px] text-slate-500">Run the scan again after the initial baseline to compare changes.</p>}
            </article>
<article className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Live URL availability · 4.0</h3><p className="mt-1 text-[10px] text-slate-500">Checks real HTTP responses for up to 20 sitemap URLs and identifies pages returning errors or timing out.</p></div><button type="button" onClick={() => void runHttpChecks()} disabled={httpLoading} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-60"><RefreshCw className={httpLoading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}/>{httpLoading ? "Checking URLs…" : "Check live URLs"}</button></div>
              {httpError && <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-300">{httpError}</div>}
              {httpChecks && <><div className="mt-3 grid grid-cols-3 gap-2"><div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Checked</p><p className="mt-1 font-mono text-xl font-semibold">{httpChecks.checked}</p></div><div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Passed</p><p className="mt-1 font-mono text-xl font-semibold text-emerald-500">{httpChecks.passed}</p></div><div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Failed</p><p className="mt-1 font-mono text-xl font-semibold text-rose-500">{httpChecks.failed}</p></div></div>
                <div className="mt-3 space-y-2">{httpChecks.results.map((item)=><div key={item.url} className="flex min-w-0 flex-col gap-1 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"><div className="min-w-0"><a href={item.url} target="_blank" rel="noreferrer" className="block break-all text-[10px] text-indigo-500 hover:underline">{item.url}</a><p className="mt-1 text-[10px] text-slate-500">{item.issue || "HTTP response received"} · {item.durationMs} ms</p></div><span className={item.ok ? "shrink-0 text-[10px] font-semibold text-emerald-500" : "shrink-0 text-[10px] font-semibold text-rose-500"}>{item.status ? `HTTP ${item.status}` : "NO RESPONSE"} · {item.ok ? "PASS" : "FAIL"}</span></div>)}</div>
                <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] font-semibold text-slate-500">HTTP check scope</p><ul className="mt-1 list-inside list-disc space-y-1 text-[10px] leading-relaxed text-slate-500">{httpChecks.limitations.map((item)=><li key={item}>{item}</li>)}</ul><p className="mt-2 text-[9px] text-slate-400">Checked {new Date(httpChecks.checkedAt).toLocaleString()}.</p></div></>}
            </article>
            <article className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">On-page technical audit · 5.0</h3><p className="mt-1 text-[10px] text-slate-500">Inspects actual server-returned HTML for title, description, canonical, robots and H1 signals on up to 10 pages.</p></div><button type="button" onClick={() => void runTechnicalChecks()} disabled={technicalLoading} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white disabled:opacity-60"><RefreshCw className={technicalLoading ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}/>{technicalLoading ? "Auditing pages…" : "Run technical audit"}</button></div>
              {technicalError && <div role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-300">{technicalError}</div>}
              {technicalAuditResult && <><div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Pages inspected</p><p className="mt-1 font-mono text-xl font-semibold">{technicalAuditResult.checked}</p></div><div className="rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] text-slate-500">Pages needing review</p><p className="mt-1 font-mono text-xl font-semibold text-amber-500">{technicalAuditResult.pagesWithIssues}</p></div></div>
                <div className="mt-3 space-y-2">{technicalAuditResult.results.map((item)=><div key={item.url} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><a href={item.url} target="_blank" rel="noreferrer" className="break-all text-[10px] text-indigo-500 hover:underline">{item.url}</a><p className="mt-1 break-words text-xs font-medium">{item.title || "No HTML title detected"}</p><p className="mt-1 break-words text-[10px] text-slate-500">{item.description || "No meta description detected"}</p><div className="mt-2 flex flex-wrap gap-2 text-[9px] text-slate-500"><span>HTTP {item.status ?? "—"}</span><span>{item.durationMs} ms</span><span>H1: {item.h1Count}</span><span>Robots: {item.robots || "default"}</span></div>{item.canonical && <p className="mt-1 break-all text-[9px] text-slate-500">Canonical: {item.canonical}</p>}<div className="mt-2 flex flex-wrap gap-1">{item.issues.length ? item.issues.map((issue)=><span key={issue} className="rounded-md bg-amber-50 px-2 py-1 text-[9px] text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">{issue}</span>) : <span className="rounded-md bg-emerald-50 px-2 py-1 text-[9px] text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">No sampled issue detected</span>}</div></div>)}</div>
                <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] font-semibold text-slate-500">Audit limitations</p><ul className="mt-1 list-inside list-disc space-y-1 text-[10px] text-slate-500">{technicalAuditResult.limitations.map((item)=><li key={item}>{item}</li>)}</ul><p className="mt-2 text-[9px] text-slate-400">Checked {new Date(technicalAuditResult.checkedAt).toLocaleString()}.</p></div></>}
            </article>
            <article className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-semibold">Detected page issues</h3><p className="mt-1 text-[10px] text-slate-500">Last scan: {new Date(monitoring.auditedAt).toLocaleString()} · grouped by page and issue.</p></div>
              <div className="flex flex-wrap gap-1">{(["all","critical","warning","info"] as const).map((value)=><button key={value} type="button" onClick={()=>setIssueFilter(value)} aria-pressed={issueFilter===value} className={issueFilter===value ? "rounded-md bg-indigo-600 px-2.5 py-1.5 text-[10px] font-semibold text-white" : "rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-500 dark:border-slate-700"}>{value==="all"?"All":value.charAt(0).toUpperCase()+value.slice(1)}</button>)}</div></div>
              <div className="mt-3 space-y-2">{visibleIssues.slice(0,150).map((item)=><div key={item.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-semibold">{item.page}</p><a href={item.url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-[10px] text-indigo-500 hover:underline">{item.url}</a></div><span className={item.severity==="critical" ? "shrink-0 rounded-full bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-500" : item.severity==="warning" ? "shrink-0 rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-500" : "shrink-0 rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] font-semibold text-indigo-400"}>{item.severity.toUpperCase()}</span></div>
                <p className="mt-2 text-xs font-medium">{item.issue}</p><p className="mt-1 text-[11px] leading-relaxed text-slate-500"><b>Why:</b> {item.why}</p><p className="mt-1 text-[11px] leading-relaxed text-slate-500"><b>Fix:</b> {item.recommendation}</p><p className="mt-2 text-[9px] text-slate-400">Category: {item.category} · Source: {item.source}</p></div>)}</div>
              {!visibleIssues.length && <p className="py-8 text-center text-xs text-slate-500">{monitoringLoading?"Scanning current pages…":"No findings in this severity filter."}</p>}
              {monitoring.issues.length>150 && <p className="mt-3 text-[10px] text-slate-400">Showing first 150 of {monitoring.issues.length} findings.</p>}
              <div className="mt-3 rounded-lg bg-slate-50 p-3 dark:bg-[#080D18]"><p className="text-[10px] font-semibold text-slate-500">Scan limitations</p><ul className="mt-1 list-inside list-disc space-y-1 text-[10px] leading-relaxed text-slate-500">{monitoring.limitations.map((item)=><li key={item}>{item}</li>)}</ul></div>
            </article></>}
          {!monitoring && monitoringLoading && <article className={panel}><p className="text-xs text-slate-500">Loading page-level SEO monitoring…</p></article>}
        </section>
<section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div><h2 className="text-sm font-semibold">SEO opportunities</h2><p className="mt-1 text-[11px] text-slate-500">Prioritized signals derived from the selected Search Console period and current page registry. These are review suggestions, not automatic edits.</p></div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
            <article className={panel}><div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Review low-CTR pages</h3><span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-500">{opportunities.lowCtr.length} found</span></div><p className="mt-1 text-[10px] text-slate-500">Pages with at least 10 impressions and CTR below 2%.</p><ul className="mt-3 space-y-2">{opportunities.lowCtr.map((item)=><li key={item.page} className="min-w-0 border-t border-slate-100 pt-2 dark:border-slate-800"><a href={item.page} target="_blank" rel="noreferrer" className="block truncate text-[11px] font-medium text-indigo-500 hover:underline">{item.page.replace(data?.publicUrl || '', '') || item.page}</a><p className="mt-1 text-[10px] text-slate-500">{number(item.impressions)} impressions · {pct(item.ctr)} CTR · position {item.position.toFixed(1)}</p></li>)}</ul>{!opportunities.lowCtr.length && <p className="mt-3 text-[11px] text-slate-500">No matching pages in this period.</p>}</article>
            <article className={panel}><div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Ranking improvement candidates</h3><span className="rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] text-indigo-400">{opportunities.ranking.length} found</span></div><p className="mt-1 text-[10px] text-slate-500">Pages averaging positions 11–30 with search impressions.</p><ul className="mt-3 space-y-2">{opportunities.ranking.map((item)=><li key={item.page} className="min-w-0 border-t border-slate-100 pt-2 dark:border-slate-800"><a href={item.page} target="_blank" rel="noreferrer" className="block truncate text-[11px] font-medium text-indigo-500 hover:underline">{item.page.replace(data?.publicUrl || '', '') || item.page}</a><p className="mt-1 text-[10px] text-slate-500">{number(item.impressions)} impressions · position {item.position.toFixed(1)}</p></li>)}</ul>{!opportunities.ranking.length && <p className="mt-3 text-[11px] text-slate-500">No matching pages in this period.</p>}</article>
            <article className={panel}><div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Metadata review queue</h3><span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-500">{opportunities.metadata.length} shown</span></div><p className="mt-1 text-[10px] text-slate-500">Registry pages with missing or unusually short metadata. Review before changing.</p><ul className="mt-3 space-y-2">{opportunities.metadata.map((item)=><li key={item.slug} className="min-w-0 border-t border-slate-100 pt-2"><a href={item.url} target="_blank" rel="noreferrer" className="block truncate text-[11px] font-medium text-indigo-500 hover:underline">{item.name}</a><p className="mt-1 text-[10px] text-slate-500">Title: {item.titleLength} chars · Description: {item.descriptionLength} chars</p></li>)}</ul>{!opportunities.metadata.length && <p className="mt-3 text-[11px] text-slate-500">No obvious metadata gaps in the current registry snapshot.</p>}</article>
          </div>
        </section>

        <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex items-end justify-between gap-3"><div><h2 className="text-sm font-semibold">Technical SEO diagnostics</h2><p className="mt-1 text-xs text-slate-500">Registry and homepage checks; these are diagnostics, not a guarantee of Google indexing.</p></div><span className="text-[10px] text-slate-400">{data.pageReports.length} tool pages scanned</span></div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4"><article className={panel}><div className="text-xs text-slate-500">Sitemap URLs</div><div className="mt-2 font-mono text-2xl font-semibold">{number(data.sitemapCount)}</div></article><article className={panel}><div className="text-xs text-slate-500">Duplicate SEO titles</div><div className="mt-2 font-mono text-2xl font-semibold">{number(data.duplicateTitles.length)}</div></article><article className={panel}><div className="text-xs text-slate-500">Missing descriptions</div><div className="mt-2 font-mono text-2xl font-semibold">{number(data.missingDescriptions.length)}</div></article><article className={panel}><div className="text-xs text-slate-500">Pages missing sitemap</div><div className="mt-2 font-mono text-2xl font-semibold">{number(data.pageReports.filter((item)=>!item.inSitemap).length)}</div></article></div>
          <article className={panel}><div className="mb-3 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-indigo-400"/><h3 className="text-sm font-semibold">Technical checks</h3></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{technicalChecks.map((item)=><div key={item.label} className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-100 p-3 dark:border-slate-800"><span className="mt-0.5">{item.ok?<CheckCircle2 className="h-4 w-4 text-emerald-500"/>:<AlertTriangle className="h-4 w-4 text-amber-500"/>}</span><div className="min-w-0"><p className="text-xs font-medium">{item.label}</p><p className="mt-1 text-[10px] text-slate-500">{item.detail}</p></div><span className={`ml-auto shrink-0 text-[10px] ${item.ok?'text-emerald-500':'text-amber-500'}`}>{item.ok?'Detected':'Not detected'}</span></div>)}</div></article>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><article className={panel}><h3 className="mb-3 text-sm font-semibold">robots.txt</h3><pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed dark:border-slate-800 dark:bg-[#080D18]">{data.robotsTxt || 'robots.txt content was not returned.'}</pre><a href={`${data.publicUrl.replace(/\/$/,'')}/robots.txt`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[11px] text-indigo-500">Open robots.txt <ExternalLink className="h-3 w-3"/></a></article><article className={panel}><h3 className="mb-3 text-sm font-semibold">SEO audit notes</h3><ul className="space-y-2 text-xs leading-relaxed text-slate-500"><li>• Sitemap coverage is compared with the current tool registry snapshot.</li><li>• Duplicate title checks are based on effective registry SEO titles.</li><li>• Homepage metadata checks do not confirm every route has valid metadata.</li><li>• Search Console can omit anonymized queries and recently collected data.</li></ul><a href={`${data.publicUrl.replace(/\/$/,'')}/sitemap.xml`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[11px] text-indigo-500">Open sitemap <ExternalLink className="h-3 w-3"/></a></article></div>
          <article className={panel}><div className="mb-3"><h3 className="text-sm font-semibold">Guide page inventory</h3><p className="mt-1 text-[11px] text-slate-500">Guides from the live registry, matched against actual sitemap URLs where available.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2 pr-3">Guide</th><th className="pb-2 pr-3">Category</th><th className="pb-2 pr-3">Reading time</th><th className="pb-2 text-right">Sitemap</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredSeoGuides.map((item)=><tr key={item.slug}><td className="max-w-[320px] py-2.5 pr-3"><div className="truncate font-medium">{item.title}</div>{item.url ? <a href={item.url} target="_blank" rel="noreferrer" className="truncate font-mono text-[10px] text-indigo-500 hover:underline">{new URL(item.url).pathname}</a> : <div className="truncate font-mono text-[10px] text-slate-500">{item.slug} · URL not found in sitemap</div>}</td><td className="py-2.5 pr-3">{item.category}</td><td className="py-2.5 pr-3">{item.readTime}</td><td className="py-2.5 text-right">{item.inSitemap?<span className="text-emerald-500">Included</span>:<span className="text-amber-500">Not found</span>}</td></tr>)}</tbody></table>{!filteredSeoGuides.length&&<div className="py-7 text-center text-xs text-slate-500">No guide records returned by the registry.</div>}</div></article>
          <article className={panel}><div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="text-sm font-semibold">Page-level SEO inspection</h3><p className="mt-1 text-[11px] text-slate-500">Search by tool name, route, title or description.</p></div><div className="relative"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"/><input type="search" value={filter} onChange={(event)=>setFilter(event.target.value)} placeholder="Filter SEO pages..." className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs sm:w-64 dark:border-slate-800 dark:bg-[#080D18]"/></div></div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="pb-2 pr-3">Tool / route</th><th className="pb-2 pr-3">SEO title</th><th className="pb-2 text-right">Title</th><th className="pb-2 text-right">Description</th><th className="pb-2 text-right">Sitemap</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{filteredSeoPages.slice(0,100).map((item)=><tr key={item.slug}><td className="max-w-[190px] py-2.5 pr-3"><div className="truncate font-medium">{item.name}</div><div className="truncate font-mono text-[10px] text-slate-500">/tools/{item.slug}</div></td><td className="max-w-[300px] truncate py-2.5 pr-3" title={item.seoTitle}>{item.seoTitle}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.titleLength}</td><td className="py-2.5 text-right font-mono tabular-nums">{item.descriptionLength}</td><td className="py-2.5 text-right">{item.inSitemap?<span className="text-emerald-500">Included</span>:<span className="text-amber-500">Missing</span>}</td></tr>)}</tbody></table>{!filteredSeoPages.length&&<div className="py-7 text-center text-xs text-slate-500">No SEO pages match this filter.</div>}</div><p className="mt-3 text-[10px] text-slate-400">Showing up to 100 matching pages. CSV export includes the complete page report returned by the API.</p></article>
        </section>
      </>}
    </div>
  );
};
