import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api/client';

interface SeoResponse {
  publicUrl: string;
  sitemapCount: number;
  robotsTxt: string;
  duplicateTitles: Array<{ title: string; slugs: string[] }>;
  missingDescriptions: string[];
  structuredDataDetected: boolean;
  canonicalTagDetected: boolean;
  openGraphDetected: boolean;
  pageReports: Array<{
    slug: string;
    name: string;
    url: string;
    seoTitle: string;
    seoDescription: string;
    inSitemap: boolean;
    titleLength: number;
    descriptionLength: number;
    hasFaqs: boolean;
  }>;
  searchConsole: {
    configured: boolean;
    siteUrl: string;
    error: string | null;
    queries?: Array<{ query: string; clicks: number; impressions: number; ctr: number; position: number }>;
    pages?: Array<{ page: string; clicks: number; impressions: number; ctr: number; position: number }>;
  };
}

export const SeoPage: React.FC = () => {
  const [data, setData] = useState<SeoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<SeoResponse>('/api/admin/seo');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load SEO diagnostics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredPages = (data?.pageReports || []).filter(
    (p) => !query.trim() || p.slug.includes(query.toLowerCase()) || p.seoTitle.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">SEO Control Center & Search Console</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live sitemap, robots.txt, canonical, OpenGraph, structured data, and Search Console reporting.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Checks
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Sitemap URLs</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.sitemapCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Duplicate Titles</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.duplicateTitles.length}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Missing Descriptions</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.missingDescriptions.length}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4 text-xs space-y-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className={`h-3.5 w-3.5 ${data.canonicalTagDetected ? 'text-emerald-500' : 'text-amber-500'}`} />
                Canonical tags
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className={`h-3.5 w-3.5 ${data.openGraphDetected ? 'text-emerald-500' : 'text-amber-500'}`} />
                Open Graph metadata
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className={`h-3.5 w-3.5 ${data.structuredDataDetected ? 'text-emerald-500' : 'text-amber-500'}`} />
                Schema.org JSON-LD
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5 space-y-3">
              <h2 className="text-sm font-semibold">robots.txt</h2>
              <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 text-xs font-mono overflow-x-auto">
                {data.robotsTxt}
              </pre>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5 space-y-3">
              <h2 className="text-sm font-semibold">Google Search Console</h2>
              {!data.searchConsole.configured || data.searchConsole.error ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#070B14] p-4 text-xs space-y-1">
                  <div className="font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                    <AlertTriangle className="h-4 w-4 text-slate-400" /> Google Search Console not configured
                    <span className="font-normal text-slate-400">· Optional</span>
                  </div>
                  <p className="text-slate-500 dark:text-slate-400">
                    {data.searchConsole.error || 'Optional: Add GOOGLE_SERVICE_ACCOUNT_JSON with Search Console access for ' + data.searchConsole.siteUrl}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2">Top Query</th>
                        <th className="py-2 text-right">Clicks</th>
                        <th className="py-2 text-right">Impr.</th>
                        <th className="py-2 text-right">Pos.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                      {(data.searchConsole.queries || []).slice(0, 8).map((q) => (
                        <tr key={q.query}>
                          <td className="py-2 font-sans">{q.query}</td>
                          <td className="py-2 text-right">{q.clicks}</td>
                          <td className="py-2 text-right">{q.impressions}</td>
                          <td className="py-2 text-right">{q.position.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Page-Level SEO Inspection ({filteredPages.length} tool routes)</h2>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Inspect tool slug or title..."
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-xs w-64"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-3 px-4 font-medium">Route</th>
                    <th className="py-3 px-4 font-medium">SEO Title</th>
                    <th className="py-3 px-4 font-medium text-right">Title / Desc</th>
                    <th className="py-3 px-4 font-medium">Sitemap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredPages.slice(0, 30).map((p) => (
                    <tr key={p.slug}>
                      <td className="py-2.5 px-4 font-mono">/tools/{p.slug}</td>
                      <td className="py-2.5 px-4 max-w-md truncate">{p.seoTitle}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        {p.titleLength}c / {p.descriptionLength}c
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {p.inSitemap ? <span className="text-emerald-500">indexed</span> : <span className="text-red-500">missing</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
