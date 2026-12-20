import React, { useMemo, useState } from 'react';
import {
  AlertCircle, AlertTriangle, Bug, CheckCircle2, Clock3, FileCode2, GitBranch,
  Info, RefreshCw, Search, ShieldAlert, X, Activity, ExternalLink, ListChecks,
  Database, Layers3, CircleHelp, ClipboardList,
} from 'lucide-react';
import type { NotificationItem } from '../types/admin';
import { apiRequest } from '../api/client';

type Kind = 'all' | 'errors' | 'changes';
type Level = 'all' | 'critical' | 'high' | 'medium' | 'low' | 'info';
type EventLevel = Exclude<Level, 'all'>;

const changeTypes = new Set(['content', 'deployment', 'change', 'release', 'cms', 'settings', 'tool', 'category', 'rollback']);
const errorTypes = new Set(['incident', 'system', 'feature_error', 'performance', 'security', 'database', 'integration', 'error', 'crash', 'failure']);
const normalise = (value?: string | null) => (value || '').trim().toLowerCase();
const isChange = (n: NotificationItem) =>
  changeTypes.has(normalise(n.related_type)) ||
  /\b(updated|changed|deployed|published|released|synced|created|rolled back|rollback)\b/i.test(n.title);
const isError = (n: NotificationItem) =>
  !isChange(n) && (n.severity === 'error' || n.severity === 'warning' || errorTypes.has(normalise(n.related_type)));

function levelFor(n: NotificationItem): EventLevel {
  const text = (n.title + ' ' + n.message).toLowerCase();
  if (/\b(critical|fatal|security breach|data loss|production down)\b/.test(text)) return 'critical';
  if (n.severity === 'error') return 'high';
  if (n.severity === 'warning') return 'medium';
  if (n.severity === 'info') return 'info';
  return 'low';
}

function sourceLabel(type?: string | null): string {
  const key = normalise(type);
  const labels: Record<string, string> = {
    cms: 'Content CMS', content: 'Content publishing', deployment: 'Deployment pipeline',
    release: 'Release management', change: 'Configuration change', settings: 'Website settings',
    tool: 'Tool catalogue', category: 'Suite / category manager', rollback: 'Rollback operation',
    integration: 'External integration', database: 'Database', security: 'Security monitor',
    performance: 'Performance monitor', feature_error: 'Feature error reporter',
    crash: 'Crash reporter', system: 'System monitor', inbox: 'Contact inbox',
  };
  return labels[key] || (type ? type.replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) : 'Unspecified source');
}

function explanationFor(n: NotificationItem, change: boolean) {
  const type = normalise(n.related_type);
  if (change) {
    if (type === 'cms' || type === 'content') return 'A content-management event was recorded. The event message below is the source-provided detail; check the CMS entry and its publication state to confirm the public result.';
    if (type === 'deployment' || /\bdeployed\b/i.test(n.title)) return 'A deployment-related event was recorded. This notification alone does not prove that the production alias is serving that deployment; verify the deployment state and production domain in Vercel.';
    if (type === 'rollback') return 'A rollback operation was recorded. Verify the target revision, resulting commit and live production state before treating the rollback as complete.';
    if (type === 'settings') return 'A website-configuration change was recorded. Compare the saved revision with the public site configuration and check the resulting production deployment.';
    return 'A change event was recorded. Use the source message and related record identifier to inspect the exact object that changed.';
  }
  if (type === 'integration') return 'An external service or its permissions may have failed. The notification message is the available evidence; run the matching integration health check to obtain a current result.';
  if (type === 'database') return 'A database-related problem was reported. Check the database connection, table availability, access policies and the original request error before changing data.';
  if (type === 'security') return 'A security-related event was reported. Review the security and audit logs, confirm whether the activity was expected, and avoid exposing credentials in notes or screenshots.';
  if (type === 'performance') return 'A performance issue was reported. Compare the affected page or operation with current response times and recent deployments; this event does not identify a root cause by itself.';
  if (type === 'feature_error' || type === 'crash') return 'A feature or runtime failure was reported. Reproduce the same action, capture the browser console and network response, then compare with the latest deployment.';
  return 'An error or warning notification was recorded. The source did not provide enough structured diagnostic data to prove a root cause; use the event message and related record to investigate.';
}

function nextChecks(n: NotificationItem, change: boolean): string[] {
  const type = normalise(n.related_type);
  if (change && (type === 'cms' || type === 'content')) return [
    'Open Content CMS and locate the entry using its slug or record ID.',
    'Check whether the item is published and whether a GitHub commit SHA was returned.',
    'Open the public page in a fresh tab and confirm the content is visible.',
  ];
  if (change && (type === 'deployment' || /\bdeployed\b/i.test(n.title))) return [
    'Open the Vercel deployment and confirm its state is READY.',
    'Confirm the production alias points to the intended deployment.',
    'Check build output and runtime logs if the public page is still incorrect.',
  ];
  if (type === 'integration') return [
    'Open Integrations & Credentials and run a fresh health check.',
    'Read the exact provider response and missing-permission list.',
    'Change only the missing permission or environment variable; never paste secret values into the event log.',
  ];
  if (type === 'database') return [
    'Check the database health result and whether the required migration exists.',
    'Inspect the failing endpoint response and server logs for the exact table or policy error.',
    'Do not run destructive SQL as a first response; back up data before any repair.',
  ];
  if (type === 'security') return [
    'Open Security & Audit Logs and inspect the actor, action, target and result.',
    'Confirm whether the activity matches an action you performed.',
    'If a credential may be exposed, rotate it at its provider and update the server environment variable.',
  ];
  return [
    'Identify the affected page, tool or API endpoint from the event message and related ID.',
    'Reproduce the same action and capture the exact browser console and network error.',
    'Compare the first failing timestamp with the latest code change or deployment.',
  ];
}

const timeLabel = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? 'Unknown time' : d.toLocaleString();
};
const styles: Record<EventLevel, string> = {
  critical: 'border-rose-500/30 bg-rose-500/10 text-rose-500',
  high: 'border-orange-500/30 bg-orange-500/10 text-orange-500',
  medium: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300',
  low: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300',
  info: 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-white/[.06] dark:text-slate-300',
};

interface Props {
  notifications: NotificationItem[];
  onRefresh: () => void;
  refreshing: boolean;
  error: string | null;
}

export const ErrorCenterPage: React.FC<Props> = ({ notifications, onRefresh, refreshing, error }) => {
  const [kind, setKind] = useState<Kind>('all');
  const [level, setLevel] = useState<Level>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<NotificationItem | null>(null);

  const records = useMemo(() => notifications.filter(n => isError(n) || isChange(n)), [notifications]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter(n =>
      (kind === 'all' || (kind === 'errors' ? isError(n) : isChange(n))) &&
      (level === 'all' || levelFor(n) === level) &&
      (!q || [n.title, n.message, n.related_type, n.related_id, n.id].join(' ').toLowerCase().includes(q))
    ).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [records, kind, level, query]);

  const critical = records.filter(n => isError(n) && levelFor(n) === 'critical').length;
  const high = records.filter(n => isError(n) && levelFor(n) === 'high').length;
  const changes = records.filter(isChange).length;
  const selectedIsChange = selected ? isChange(selected) : false;
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const updateStatus = async (status: NotificationItem['status']) => {
    if (!selected || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      await apiRequest('/api/admin/notifications/' + encodeURIComponent(selected.id), {
        method: 'PATCH', body: JSON.stringify({ status }),
      });
      setSelected({ ...selected, status });
      onRefresh();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Unable to update this event status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-indigo-500"><Activity className="h-4 w-4" /> System intelligence</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Error &amp; Change Center</h1>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">
            Investigate reported failures and recorded updates. Each report separates source evidence from suggested checks, so an unverified guess is never presented as the root cause.
          </p>
        </div>
        <button onClick={onRefresh} disabled={refreshing} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-medium dark:border-slate-700">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh events
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={<ShieldAlert className="h-4 w-4 text-rose-500" />} label="Critical reports" value={critical} hint="Explicit critical/fatal signals only" />
        <Metric icon={<AlertCircle className="h-4 w-4 text-orange-500" />} label="High severity" value={high} hint="Source marked as error" />
        <Metric icon={<Bug className="h-4 w-4 text-amber-500" />} label="All error reports" value={records.filter(isError).length} hint="Errors and warnings" />
        <Metric icon={<GitBranch className="h-4 w-4 text-indigo-500" />} label="Change reports" value={changes} hint="Published, config and release events" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600 dark:border-slate-800 dark:bg-white/[.03] dark:text-slate-400">
        <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200"><Info className="h-4 w-4 text-indigo-500" /> Data coverage</div>
        <p className="mt-1">This view currently reads the latest notification feed (up to 100 records when Supabase is connected). It cannot show an event that never generated a notification, and it cannot invent stack traces, affected-user counts or a confirmed root cause when the source did not store them.</p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]">
        <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'errors', 'changes'] as const).map(v => (
              <button key={v} onClick={() => setKind(v)} className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize ${kind === v ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 dark:bg-white/[.06]'}`}>
                {v === 'all' ? 'All events' : v}
              </button>
            ))}
            <span className="ml-auto text-xs text-slate-500">{visible.length} shown · {records.length} loaded</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_190px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search event, feature, message or ID..." aria-label="Search errors and changes" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-[#070B14]" />
            </div>
            <select value={level} onChange={e => setLevel(e.target.value as Level)} aria-label="Filter severity" className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-[#070B14]">
              <option value="all">All severity levels</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {visible.map(n => {
            const change = isChange(n);
            const sev = levelFor(n);
            return (
              <button key={n.id} onClick={() => setSelected(n)} className="flex w-full gap-3 p-4 text-left transition hover:bg-slate-50 dark:hover:bg-white/[.035]">
                <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${change ? 'bg-indigo-500/10 text-indigo-500' : 'bg-rose-500/10 text-rose-500'}`}>
                  {change ? <FileCode2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{n.title}</span>
                    <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${styles[sev]}`}>{change ? 'change' : sev}</span>
                  </span>
                  <span className="mt-1 block line-clamp-2 text-sm leading-5 text-slate-500 dark:text-slate-400">{n.message}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                    {timeLabel(n.created_at)} · {sourceLabel(n.related_type)} · {n.status}
                    {n.related_id && <> · <span className="font-mono">{n.related_id}</span></>}
                  </span>
                </span>
                <span className="self-center text-xs font-semibold text-indigo-500">Investigate →</span>
              </button>
            );
          })}
          {visible.length === 0 && <div className="p-12 text-center"><CircleHelp className="mx-auto h-6 w-6 text-slate-400" /><p className="mt-3 text-sm font-medium">No matching reports</p><p className="mt-1 text-xs text-slate-500">Try another category, severity or search term. If the feed is empty, no matching notification has been recorded.</p></div>}
        </div>
      </section>

      {selected && (
        <div className="fixed inset-0 z-[100] flex justify-end bg-slate-950/55 backdrop-blur-sm" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }} role="presentation">
          <aside role="dialog" aria-modal="true" aria-label="Detailed event investigation" className="flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0B1120]">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/95 p-5 backdrop-blur dark:border-slate-800 dark:bg-[#0B1120]/95">
              <div><div className="text-[10px] font-bold uppercase tracking-[.18em] text-indigo-500">Investigation report</div><h2 className="mt-1 text-lg font-semibold">Event details &amp; evidence</h2></div>
              <button onClick={() => setSelected(null)} aria-label="Close details" className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10"><X className="h-5 w-5" /></button>
            </header>
            <div className="space-y-5 p-5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md border px-2 py-1 text-[10px] font-bold uppercase ${styles[levelFor(selected)]}`}>{selectedIsChange ? 'change event' : levelFor(selected) + ' severity'}</span>
                  <span className="text-xs text-slate-400">{sourceLabel(selected.related_type)}</span>
                  <span className="text-xs text-slate-400">· {selected.status}</span>
                </div>
                <h3 className="mt-3 text-xl font-semibold">{selected.title}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-300">{selected.message || 'The event source did not provide a message.'}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Detail label="Event timestamp" value={timeLabel(selected.created_at)} icon={<Clock3 className="h-4 w-4 text-indigo-500" />} />
                <Detail label="Event source" value={sourceLabel(selected.related_type)} icon={<Layers3 className="h-4 w-4 text-indigo-500" />} />
                <Detail label="Related record ID" value={selected.related_id || 'Not supplied by source'} icon={<Database className="h-4 w-4 text-indigo-500" />} />
                <Detail label="Notification ID" value={selected.id} icon={<ClipboardList className="h-4 w-4 text-indigo-500" />} />
              </div>

              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <h4 className="flex items-center gap-2 text-sm font-semibold"><Info className="h-4 w-4 text-indigo-500" /> What this event means</h4>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{explanationFor(selected, selectedIsChange)}</p>
              </section>

              <section>
                <h4 className="flex items-center gap-2 text-sm font-semibold"><ListChecks className="h-4 w-4 text-indigo-500" /> Recommended investigation steps</h4>
                <ol className="mt-2 space-y-2">
                  {nextChecks(selected, selectedIsChange).map((step, index) => (
                    <li key={step} className="flex gap-3 rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600 dark:bg-white/[.04] dark:text-slate-300">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/10 text-xs font-bold text-indigo-500">{index + 1}</span>{step}
                    </li>
                  ))}
                </ol>
              </section>

              <section>
                <h4 className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="h-4 w-4 text-emerald-500" /> Confirmed source evidence</h4>
                <div className="mt-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800">
                  <Evidence label="Original severity" value={selected.severity} />
                  <Evidence label="Related type" value={selected.related_type || 'Not supplied'} />
                  <Evidence label="Related ID" value={selected.related_id || 'Not supplied'} />
                  <Evidence label="Notification status" value={selected.status} />
                  <Evidence label="Created at" value={selected.created_at} />
                </div>
              </section>

              <section className="rounded-xl border border-amber-500/20 bg-amber-500/[.05] p-4">
                <h4 className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300"><AlertTriangle className="h-4 w-4" /> Root-cause confidence: not established</h4>
                <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-400">The current notification schema stores a title, message, severity, source type, related ID, status and timestamp. It does not store a stack trace, request URL, browser/device details, deployment SHA, affected-user count or verified resolution. Those details must come from the original reporting system; this page deliberately does not fabricate them.</p>
              </section>

              <section className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button type="button" disabled={updatingStatus || selected.status === 'read'} onClick={() => void updateStatus('read')} className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{updatingStatus ? 'Saving…' : 'Mark as reviewed'}</button>
                <button type="button" disabled={updatingStatus || selected.status === 'archived'} onClick={() => void updateStatus('archived')} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-700">Archive event</button>
                <button type="button" disabled={updatingStatus || selected.status === 'unread'} onClick={() => void updateStatus('unread')} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold disabled:opacity-50 dark:border-slate-700">Reopen</button>
              </section>

              <section>
                <h4 className="text-sm font-semibold">Raw event record</h4>
                <pre className="mt-2 max-h-[38vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-800 bg-[#070B14] p-4 font-mono text-xs leading-6 text-emerald-300">{JSON.stringify(selected, null, 2)}</pre>
              </section>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};

const Metric: React.FC<{ icon: React.ReactNode; label: string; value: number; hint: string }> = ({ icon, label, value, hint }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]">
    <div className="flex items-center gap-2 text-xs text-slate-500">{icon}{label}</div>
    <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
    <div className="mt-1 text-[10px] text-slate-400">{hint}</div>
  </div>
);

const Detail: React.FC<{ label: string; value: string; icon: React.ReactNode }> = ({ label, value, icon }) => (
  <div className="min-w-0 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
    <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">{icon}{label}</div>
    <div className="mt-1 break-all text-sm">{value}</div>
  </div>
);

const Evidence: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex flex-wrap justify-between gap-2 border-b border-slate-100 py-2 last:border-0 dark:border-slate-800">
    <span className="text-xs text-slate-500">{label}</span><span className="break-all text-right font-mono text-xs">{value}</span>
  </div>
);
