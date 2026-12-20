import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { Activity, AlertTriangle, CheckCircle2, Clock3, ExternalLink, GitCommitHorizontal, RefreshCw, Rocket } from 'lucide-react';

type Deployment = {
  id: string; url: string | null; state: string; target: string;
  createdAt: string | null; readyAt: string | null; durationMs: number | null;
  commitSha: string | null; commitMessage: string | null; branch: string | null;
};
type Payload = {
  configured: boolean; message?: string; projectId: string; checkedAt?: string;
  deployments: Deployment[];
  health: { ok: boolean; status: number | null; checkedAt: string; url: string; error?: string };
};

const stateTone = (state: string) => {
  const value = state.toUpperCase();
  if (value === 'READY') return 'text-emerald-500 bg-emerald-500/10';
  if (value === 'ERROR' || value === 'CANCELED' || value === 'BLOCKED') return 'text-rose-500 bg-rose-500/10';
  return 'text-amber-500 bg-amber-500/10';
};
const time = (value: string | null) => value ? new Date(value).toLocaleString() : 'Not available';
const duration = (value: number | null) => value == null ? 'Pending / unavailable' : value < 60000 ? `${Math.round(value / 1000)}s` : `${Math.floor(value / 60000)}m ${Math.round(value % 60000 / 1000)}s`;

export const DeploymentMonitorPage: React.FC = () => {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await apiRequest<Payload>('/api/admin/deployments')); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to load deployment history.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const production = data?.deployments.filter((item) => item.target === 'production') || [];
  const latestProduction = production[0];
  const previousProduction = production.find((item) => item.id !== latestProduction?.id && item.state === 'READY');

  return <div className="space-y-6">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div><div className="flex items-center gap-2"><Rocket className="h-5 w-5 text-indigo-500" /><h1 className="text-xl font-semibold tracking-tight">Deployment Monitor</h1></div><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Production releases, build history and a live public-site reachability check.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white disabled:opacity-60"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
    </header>

    {error && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">{error}</div>}
    {loading && !data ? <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0D1322]">Loading release history…</div> : data && <>
      {!data.configured && <div className="rounded-xl border border-amber-300/60 bg-amber-50/70 p-4 text-xs leading-5 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-200"><strong>Deployment API not connected.</strong> {data.message} Add VERCEL_TOKEN to the admin server environment to enable deployment history. The public-site check below remains available.</div>}
      {data.configured && data.message && <div className="rounded-xl border border-amber-300/60 bg-amber-50/70 p-4 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-200">{data.message}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><p className="text-xs text-slate-500">Public site</p><div className="mt-2 flex items-center gap-2 text-sm font-semibold">{data.health.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertTriangle className="h-4 w-4 text-rose-500" />}{data.health.ok ? 'Reachable' : 'Check failed'}</div><p className="mt-1 text-[10px] text-slate-500">HTTP {data.health.status ?? 'Unavailable'}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><p className="text-xs text-slate-500">Latest production release</p><p className="mt-2 text-sm font-semibold">{latestProduction?.state || 'No release data'}</p><p className="mt-1 text-[10px] text-slate-500">{time(latestProduction?.createdAt || null)}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><p className="text-xs text-slate-500">Production releases loaded</p><p className="mt-2 font-mono text-2xl font-semibold">{production.length}</p><p className="mt-1 text-[10px] text-slate-500">Latest 20 deployment records requested</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><p className="text-xs text-slate-500">Latest build duration</p><p className="mt-2 text-sm font-semibold">{duration(latestProduction?.durationMs ?? null)}</p><p className="mt-1 text-[10px] text-slate-500">Vercel created-to-ready time</p></div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]">
        <div className="flex items-center gap-2"><GitCommitHorizontal className="h-4 w-4 text-indigo-500" /><h2 className="text-sm font-semibold">Latest release comparison</h2></div>
        {latestProduction ? <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Current production</p><p className="mt-2 text-xs font-semibold">{latestProduction.commitMessage || 'Commit message unavailable'}</p><p className="mt-2 break-all font-mono text-[10px] text-slate-500">{latestProduction.commitSha || 'Commit SHA unavailable'}</p><p className="mt-1 text-[10px] text-slate-500">{latestProduction.branch || 'Branch unavailable'} · {latestProduction.state}</p></div>
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Previous ready production</p><p className="mt-2 text-xs font-semibold">{previousProduction?.commitMessage || 'No previous ready release returned'}</p><p className="mt-2 break-all font-mono text-[10px] text-slate-500">{previousProduction?.commitSha || 'Commit SHA unavailable'}</p><p className="mt-1 text-[10px] text-slate-500">{previousProduction ? time(previousProduction.createdAt) : 'Comparison needs another successful production release'}</p></div>
        </div> : <p className="mt-3 text-xs text-slate-500">No deployment records were returned for this project.</p>}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]">
        <div className="border-b border-slate-200 p-4 dark:border-slate-800"><h2 className="text-sm font-semibold">Deployment history</h2><p className="mt-1 text-[10px] text-slate-500">Vercel API records only; no synthetic releases or uptime claims.</p></div>
        {data.deployments.length ? <div className="divide-y divide-slate-100 dark:divide-slate-800">{data.deployments.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
          <span className={`inline-flex w-fit rounded-md px-2 py-1 text-[10px] font-bold ${stateTone(item.state)}`}>{item.state}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{item.commitMessage || item.url || item.id || 'Deployment'}</p><p className="mt-1 text-[10px] text-slate-500">{item.target} · {item.branch || 'branch unavailable'} · {time(item.createdAt)}</p><p className="mt-1 truncate font-mono text-[9px] text-slate-400">{item.commitSha || item.id}</p></div>
          <div className="flex items-center gap-3 text-[10px] text-slate-500"><span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{duration(item.durationMs)}</span>{item.url && <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Open <ExternalLink className="h-3 w-3" /></a>}</div>
        </article>)}</div> : <div className="p-8 text-center text-xs text-slate-500">{data.configured ? 'No deployments returned by Vercel.' : 'Connect Vercel API access to load release history.'}</div>}
      </section>
      <p className="text-[10px] text-slate-500">Last checked: {time(data.checkedAt || data.health.checkedAt)} · Site probe: {data.health.url}{data.health.error ? ` · ${data.health.error}` : ''}</p>
    </>}
  </div>;
};
