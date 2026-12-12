import React, { useMemo, useState } from 'react';
import { Archive, BellRing, CheckCheck, RefreshCw, Search, AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type { NotificationItem } from '../types/admin';

type Status = 'read' | 'unread' | 'archived';
interface Props {
  notifications: NotificationItem[];
  unreadCount: number;
  onUpdate: (id: string, status: Status) => Promise<void>;
  onBulkUpdate: (ids: string[], status: Status, scope?: 'unread') => Promise<void>;
  onRefresh: () => void;
  refreshing: boolean;
  error: string | null;
}
const timeLabel = (value: string) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unknown date';
  return date.toLocaleString();
};
export const NotificationsPage: React.FC<Props> = ({ notifications, unreadCount, onUpdate, onBulkUpdate, onRefresh, refreshing, error }) => {
  const [filter, setFilter] = useState<'all' | Status>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notifications.filter((item) => (filter === 'all' ? true : item.status === filter)
      && (!q || `${item.title} ${item.message} ${item.related_type || ''}`.toLowerCase().includes(q)))
      .sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [notifications, filter, query]);
  const markAllRead = async () => {
    setBusy(true);
    try { await onBulkUpdate([], 'read', 'unread'); } finally { setBusy(false); }
  };
  const archiveShown = async () => {
    setBusy(true);
    try { await onBulkUpdate(visible.filter((n) => n.status !== 'archived').map((n) => n.id), 'archived'); } finally { setBusy(false); }
  };
  return <div className="min-w-0 space-y-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-500"><BellRing className="h-4 w-4" /> Activity history</div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">NOVA Pulse</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">A persistent history of NOVA events. Reading or archiving an alert updates its saved status, not its history.</p>
      </div>
      <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-medium dark:border-slate-700"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh</button>
    </div>
    {error && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><div className="text-xs text-slate-500">Loaded alerts</div><div className="mt-1 text-2xl font-semibold tabular-nums">{notifications.length}</div></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><div className="text-xs text-slate-500">Unread alerts</div><div className="mt-1 text-2xl font-semibold tabular-nums">{unreadCount}</div></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]"><div className="text-xs text-slate-500">Read / archived</div><div className="mt-1 text-2xl font-semibold tabular-nums">{notifications.filter(n => n.status !== 'unread').length}</div></div>
    </div>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-black/25">
            {(['all','unread','read','archived'] as const).map(s => <button key={s} type="button" onClick={() => setFilter(s)} className={`rounded-lg px-3 py-2 text-xs font-semibold capitalize ${filter===s?'bg-white text-indigo-700 shadow-sm dark:bg-slate-700 dark:text-white':'text-slate-500'}`}>{s}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void markAllRead()} disabled={busy || unreadCount===0} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"><CheckCheck className="h-3.5 w-3.5"/> Mark all read</button>
            <button type="button" onClick={() => void archiveShown()} disabled={busy || visible.length===0 || filter==='archived'} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"><Archive className="h-3.5 w-3.5"/> Archive shown</button>
          </div>
        </div>
        <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} aria-label="Search all notifications" placeholder="Search saved notifications..." className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-[#070B14]"/></div>
        <p className="text-[11px] text-slate-400">Showing {visible.length} of {notifications.length} notifications currently loaded.</p>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {visible.map(n => {
          const Icon = n.severity==='error' ? AlertCircle : n.severity==='warning' ? AlertTriangle : Info;
          return <article key={n.id} className={`flex gap-3 p-4 ${n.status==='unread'?'bg-indigo-50/40 dark:bg-indigo-400/[0.035]':''}`}>
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${n.severity==='error'?'bg-rose-500/10 text-rose-500':n.severity==='warning'?'bg-amber-500/10 text-amber-500':'bg-sky-500/10 text-sky-500'}`}><Icon className="h-4 w-4"/></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="text-sm font-semibold">{n.title}</h2><span className="text-[10px] text-slate-400">{timeLabel(n.created_at)}</span></div>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-300">{n.message}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px]">
                <span className="rounded-md bg-slate-100 px-2 py-1 uppercase tracking-wide text-slate-500 dark:bg-white/[0.06]">{n.related_type || 'general'}</span>
                <span className="rounded-md bg-slate-100 px-2 py-1 capitalize text-slate-500 dark:bg-white/[0.06]">{n.status}</span>
                {n.status==='unread' && <button type="button" onClick={()=>void onUpdate(n.id,'read')} className="font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Mark read</button>}
                {n.status==='read' && <button type="button" onClick={()=>void onUpdate(n.id,'unread')} className="font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Mark unread</button>}
                {n.status!=='archived' ? <button type="button" onClick={()=>void onUpdate(n.id,'archived')} className="font-semibold text-slate-500 hover:text-rose-500">Archive</button> : <button type="button" onClick={()=>void onUpdate(n.id,'unread')} className="font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Restore</button>}
              </div>
            </div>
          </article>;
        })}
        {visible.length===0 && <div className="p-12 text-center text-sm text-slate-500">No notifications match this view.</div>}
      </div>
    </section>
  </div>;
};
