import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowRight, BellRing, CheckCircle2, Download,
  Clock3, Command, DatabaseBackup, MessageSquare, RefreshCw,
  Search, Send, ShieldCheck, Star, Users, Workflow, XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client';

type Stage = 'new' | 'in_progress' | 'waiting' | 'resolved';
type Ticket = {
  id: string; ticket_id: string; category: string; subject: string; priority: string;
  sender_name: string; sender_email: string; message: string; created_at: string;
  workflow_stage: Stage; sla_due_at: string; sla_state: string; sla_remaining_ms: number | null;
  replied_at?: string | null;
};
type Customer = {
  email: string; name: string; totalTickets: number; openTickets: number;
  lastContactAt: string; categories: string[];
  tickets: Array<{ id: string; ticket_id: string; subject: string; category: string; stage: Stage; created_at: string; message: string; priority: string }>;
};
type Audit = { id: string; actor_id: string; action: string; target_type: string; target_id: string; result: string; created_at: string };
type Preferences = { emailNotificationsEnabled: boolean; notificationEmail: string; slaHours: number };
type Overview = {
  stats: { total: number; last7Messages: number; last30Messages: number; dailyActivity: Array<{ date: string; count: number }>; categories: Record<string, number>; open: number; overdue: number; dueSoon: number; resolved: number; averageResponseMs: number | null; satisfactionAverage: number | null; satisfactionResponses: number; satisfactionInvites: number; resolutionRate: number };
  messages: Ticket[]; audit: Audit[]; satisfaction: Array<{ id: string; ticket_id: string; rating: number | null; submitted_at: string | null }>;
  preferences: Preferences; generatedAt: string;
};
type SearchResult = { type: string; id: string; title: string; subtitle: string; url: string; createdAt?: string };
const stages: Array<{ id: Stage; label: string; tone: string }> = [
  { id: 'new', label: 'New', tone: 'border-sky-500/30 bg-sky-500/10' },
  { id: 'in_progress', label: 'In progress', tone: 'border-indigo-500/30 bg-indigo-500/10' },
  { id: 'waiting', label: 'Waiting', tone: 'border-amber-500/30 bg-amber-500/10' },
  { id: 'resolved', label: 'Resolved', tone: 'border-emerald-500/30 bg-emerald-500/10' },
];
const panel = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]';
const control = 'h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-[#070B14] dark:text-slate-100';
const primary = 'inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50';
const secondary = 'inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
const stageLabel = (stage: Stage) => stages.find((s) => s.id === stage)?.label || stage;
const duration = (ms: number | null) => {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return minutes + 'm';
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + 'h ' + (minutes % 60) + 'm' : Math.floor(hours / 24) + 'd';
};
const when = (value?: string | null) => value ? new Date(value).toLocaleString() : '—';
const slaLabel = (ticket: Ticket) => ticket.workflow_stage === 'resolved' ? 'Resolved' : (ticket.sla_remaining_ms ?? 0) < 0 ? 'Overdue by ' + duration(Math.abs(ticket.sla_remaining_ms ?? 0)) : 'Due in ' + duration(ticket.sla_remaining_ms);

interface OperationsPageProps { globalQuery?: string; onGlobalQueryChange?: (value: string) => void; onNavigate?: (section: 'tools' | 'inbox') => void; }

export const OperationsPage: React.FC<OperationsPageProps> = ({ globalQuery = '', onGlobalQueryChange, onNavigate }) => {
  const [tab, setTab] = useState<'overview' | 'board' | 'customers' | 'analytics' | 'notifications' | 'activity' | 'backup'>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [board, setBoard] = useState<Ticket[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [preferences, setPreferences] = useState<Preferences>({ emailNotificationsEnabled: false, notificationEmail: '', slaHours: 24 });
  const [resendConfigured, setResendConfigured] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [o, c, b, p] = await Promise.all([
        apiRequest<Overview>('/api/admin/ops/overview'),
        apiRequest<{ customers: Customer[] }>('/api/admin/ops/customers'),
        apiRequest<{ messages: Ticket[] }>('/api/admin/ops/board'),
        apiRequest<{ preferences: Preferences; resendConfigured: boolean }>('/api/admin/ops/preferences'),
      ]);
      setOverview(o); setCustomers(c.customers || []); setBoard(b.messages || []);
      setPreferences(p.preferences); setResendConfigured(p.resendConfigured);
      setSelectedCustomer((current) => current || c.customers?.[0]?.email || '');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to load Operations Suite.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { setQuery(globalQuery); }, [globalQuery]);
  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return; }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{ results: SearchResult[] }>('/api/admin/ops/search?q=' + encodeURIComponent(query.trim()));
        setResults(res.results || []);
      } catch (err) { setError(err instanceof Error ? err.message : 'Global search failed.'); }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const selected = customers.find((c) => c.email === selectedCustomer) || null;
  const stats = overview?.stats;
  const grouped = useMemo(() => Object.fromEntries(stages.map((stage) => [stage.id, board.filter((m) => m.workflow_stage === stage.id)])) as Record<Stage, Ticket[]>, [board]);

  const moveTicket = async (id: string, stage: Stage) => {
    setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/ops/board/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ stage }) });
      setNotice('Ticket moved to ' + stageLabel(stage) + '.');
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not move ticket.'); }
  };

  const inviteFeedback = async (id: string) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/ops/satisfaction/invite/' + encodeURIComponent(id), { method: 'POST' });
      setNotice(res.message || 'Feedback invitation sent.');
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not send feedback invitation.'); }
    finally { setBusy(false); }
  };

  const savePreferences = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const res = await apiRequest<{ preferences: Preferences }>('/api/admin/ops/preferences', { method: 'PUT', body: JSON.stringify({ preferences }) });
      setPreferences(res.preferences); setNotice('Support settings saved.');
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save settings.'); }
    finally { setBusy(false); }
  };

  const sendTestEmail = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest('/api/admin/ops/notifications/test', { method: 'POST', body: JSON.stringify({ to: preferences.notificationEmail }) });
      setNotice('Test notification accepted by Resend.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Test email failed.'); }
    finally { setBusy(false); }
  };

  const exportBackup = async () => {
    setBusy(true); setError('');
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/admin/ops/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = 'nova-admin-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      setNotice('Backup exported successfully.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Backup export failed.'); }
    finally { setBusy(false); }
  };

  const restoreBackup = async () => {
    if (!restoreFile) return;
    if (!window.confirm('Merge this backup into the live database? Existing records will be updated where IDs match; records missing from the backup will not be deleted.')) return;
    if (restoreFile.size > 3.5 * 1024 * 1024) { setError('Backup file is too large. Keep restore files under 3.5 MB.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const raw = await restoreFile.text();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const res = await apiRequest<{ restoredRows: number; note: string }>('/api/admin/ops/backup/restore', { method: 'POST', body: JSON.stringify(parsed) });
      setNotice('Restore merged ' + res.restoredRows + ' rows. ' + res.note);
      setRestoreFile(null); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Restore failed. Check the backup file.'); }
    finally { setBusy(false); }
  };

  const tabs = [
    ['overview', 'Overview', Activity], ['board', 'Kanban board', Workflow],
    ['customers', 'Customers', Users], ['analytics', 'Analytics', Clock3],
    ['notifications', 'Notifications', BellRing], ['activity', 'Activity log', ShieldCheck],
    ['backup', 'Backup & restore', DatabaseBackup],
  ] as const;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-indigo-500"><Command className="h-4 w-4" /> NOVA operations</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Support command centre</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">SLA tracking, customer profiles, ticket workflow, support analytics, notifications and safe backups.</p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row xl:w-auto">
          <div className="relative min-w-0 flex-1 xl:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(e) => { setQuery(e.target.value); onGlobalQueryChange?.(e.target.value); }} placeholder="Search tickets, customers, tools, activity..." className={control + ' w-full pl-9'} aria-label="Search across NOVA" />
            {query && <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400"><XCircle className="h-4 w-4" /></button>}
            {results.length > 0 && <div className="absolute left-0 right-0 top-12 z-30 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-[#111827]">
              {results.map((r) => <button key={r.type + r.id} onClick={() => {
                if (r.type === 'tool') { onNavigate?.('tools'); return; }
                if (r.type === 'ticket') setTab('board'); else setTab('activity');
                setResults([]); setQuery(''); onGlobalQueryChange?.('');
              }} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800">
                <div className="text-sm font-medium">{r.title}</div><div className="text-xs text-slate-500">{r.type} · {r.subtitle}</div>
              </button>)}
            </div>}
          </div>
          <button type="button" onClick={() => void refresh()} className={secondary}><RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} /> Refresh</button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</div>}

      <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0A1020]">
        {tabs.map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setTab(id)} className={'inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ' + (tab === id ? 'bg-white text-indigo-600 shadow-sm dark:bg-[#1A2438] dark:text-indigo-300' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white')}><Icon className="h-3.5 w-3.5" />{label}</button>)}
      </div>

      {loading && !overview ? <div className={panel + ' p-12 text-center text-sm text-slate-500'}>Loading operations data…</div> : null}

      {tab === 'overview' && stats && <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {([
            { label: 'Open tickets', value: stats.open, Icon: MessageSquare },
            { label: 'Overdue SLA', value: stats.overdue, Icon: AlertTriangle },
            { label: 'Due soon', value: stats.dueSoon, Icon: Clock3 },
            { label: 'Resolved', value: stats.resolved, Icon: CheckCircle2 },
          ] as Array<{ label: string; value: number; Icon: React.ElementType<{ className?: string }> }>).map(({ label, value, Icon }) => <div key={label} className={panel + ' p-4'}>
            <div className="flex items-center justify-between text-xs text-slate-500"><span>{label}</span><Icon className="h-4 w-4" /></div>
            <div className="mt-3 text-2xl font-semibold tabular-nums">{value}</div>
          </div>)}
        </div>
        <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <section className={panel + ' p-4'}>
            <div className="flex items-center justify-between"><h2 className="font-semibold">SLA attention queue</h2><button onClick={() => setTab('board')} className="text-xs font-semibold text-indigo-500">Open board <ArrowRight className="ml-1 inline h-3 w-3" /></button></div>
            <div className="mt-3 space-y-2">
              {overview.messages.filter((m) => m.workflow_stage !== 'resolved' && (m.sla_state === 'overdue' || m.sla_state === 'due_soon')).slice(0, 8).map((m) => <div key={m.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                <div className="min-w-0"><div className="truncate text-sm font-semibold">{m.subject || m.ticket_id}</div><div className="truncate text-xs text-slate-500">{m.ticket_id} · {m.sender_email}</div></div>
                <div className="flex shrink-0 items-center gap-2"><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (m.sla_state === 'overdue' ? 'bg-rose-500/10 text-rose-500' : 'bg-amber-500/10 text-amber-500')}>{m.sla_state === 'overdue' ? 'OVERDUE' : 'DUE SOON'}</span><span className="text-xs tabular-nums text-slate-500">{slaLabel(m)}</span></div>
              </div>)}
              {overview.messages.every((m) => m.workflow_stage === 'resolved' || !['overdue', 'due_soon'].includes(m.sla_state)) && <p className="py-8 text-center text-sm text-slate-500">No overdue or near-deadline tickets. Nice.</p>}
            </div>
          </section>
          <section className={panel + ' p-4'}>
            <h2 className="font-semibold">Support health</h2>
            <div className="mt-4 space-y-4">
              <div><div className="flex justify-between text-xs text-slate-500"><span>Resolution rate</span><strong className="text-slate-900 dark:text-white">{stats.resolutionRate}%</strong></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: stats.resolutionRate + '%' }} /></div></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#080D18]"><div className="text-xs text-slate-500">Avg. first response</div><div className="mt-1 text-xl font-semibold">{duration(stats.averageResponseMs)}</div></div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#080D18]"><div className="text-xs text-slate-500">Customer rating</div><div className="mt-1 flex items-center gap-1 text-xl font-semibold">{stats.satisfactionAverage ?? '—'} <Star className="h-4 w-4 fill-amber-400 text-amber-400" /></div></div>
              </div>
              <div className="text-xs text-slate-500">{stats.satisfactionResponses} customer ratings from {stats.satisfactionInvites} invitations.</div>
            </div>
          </section>
        </div>
      </div>}

      {tab === 'board' && <section className={panel + ' p-3 sm:p-4'}>
        <div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold">Ticket workflow</h2><p className="text-xs text-slate-500">Drag a ticket to another stage, or use the stage menu.</p></div><span className="text-xs text-slate-500">{board.length} tickets</span></div>
        <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-4">
          {stages.map((stage) => <div key={stage.id} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) void moveTicket(id, stage.id); }} className={'min-w-0 rounded-xl border p-2.5 ' + stage.tone}>
            <div className="mb-3 flex items-center justify-between px-1"><h3 className="text-sm font-semibold">{stage.label}</h3><span className="rounded-full bg-white/70 px-2 py-0.5 text-xs font-semibold dark:bg-black/20">{grouped[stage.id].length}</span></div>
            <div className="space-y-2">
              {grouped[stage.id].map((m) => <article key={m.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', m.id)} className="cursor-grab rounded-xl border border-slate-200 bg-white p-3 shadow-sm active:cursor-grabbing dark:border-slate-700 dark:bg-[#0B1220]">
                <div className="flex items-start justify-between gap-2"><span className="text-[10px] font-bold tracking-wide text-slate-400">{m.ticket_id}</span><span className={'shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ' + (m.sla_state === 'overdue' ? 'bg-rose-500/10 text-rose-500' : m.sla_state === 'due_soon' ? 'bg-amber-500/10 text-amber-600' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>{m.sla_state === 'overdue' ? 'Overdue' : m.sla_state === 'due_soon' ? 'Due soon' : stage.id === 'resolved' ? 'Done' : 'On track'}</span></div>
                <h4 className="mt-2 line-clamp-2 text-sm font-semibold">{m.subject || '(no subject)'}</h4><p className="mt-1 truncate text-xs text-slate-500">{m.sender_name || m.sender_email}</p>
                <div className="mt-3 flex items-center justify-between gap-2"><span className="text-[10px] uppercase text-slate-400">{m.priority} · {m.category}</span><select aria-label={'Move ' + m.ticket_id} value={stage.id} onChange={(e) => void moveTicket(m.id, e.target.value as Stage)} className="max-w-28 rounded-lg border border-slate-200 bg-transparent px-1.5 py-1 text-[10px] dark:border-slate-700">{stages.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400"><span>{slaLabel(m)} · {when(m.sla_due_at)}</span><button onClick={() => void inviteFeedback(m.id)} disabled={busy || stage.id !== 'resolved'} title={stage.id !== 'resolved' ? 'Resolve ticket before requesting feedback' : 'Email a feedback request'} className="font-semibold text-indigo-500 disabled:opacity-30">Request rating</button></div>
              </article>)}
              {grouped[stage.id].length === 0 && <div className="rounded-lg border border-dashed border-slate-300/70 px-2 py-8 text-center text-xs text-slate-400 dark:border-slate-700">Drop tickets here</div>}
            </div>
          </div>)}
        </div>
      </section>}

      {tab === 'customers' && <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
        <section className={panel + ' min-w-0 p-3'}>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Customer directory</h2><span className="text-xs text-slate-500">{customers.length} customers</span></div>
          <div className="max-h-[65vh] space-y-1 overflow-y-auto">
            {customers.map((c) => <button key={c.email} onClick={() => setSelectedCustomer(c.email)} className={'w-full rounded-xl p-3 text-left ' + (selectedCustomer === c.email ? 'bg-indigo-500/10 ring-1 ring-indigo-500/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60')}>
              <div className="truncate text-sm font-semibold">{c.name}</div><div className="truncate text-xs text-slate-500">{c.email}</div><div className="mt-2 flex gap-3 text-[10px] text-slate-400"><span>{c.totalTickets} tickets</span><span>{c.openTickets} open</span></div>
            </button>)}
            {!customers.length && <p className="p-8 text-center text-sm text-slate-500">No customer history yet.</p>}
          </div>
        </section>
        <section className={panel + ' min-w-0 p-4'}>
          {selected ? <>
            <div className="border-b border-slate-200 pb-4 dark:border-slate-800"><div className="text-lg font-semibold">{selected.name}</div><div className="mt-1 break-all text-sm text-slate-500">{selected.email}</div><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs dark:bg-slate-800">{selected.totalTickets} total tickets</span><span className="rounded-lg bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-500">{selected.openTickets} open</span></div><div className="mt-2 text-xs text-slate-500">Last contact: {when(selected.lastContactAt)}</div></div>
            <h3 className="mb-3 mt-4 text-sm font-semibold">Conversation history</h3>
            <div className="space-y-3">{selected.tickets.map((t) => <div key={t.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{t.subject}</strong><span className="text-[10px] text-slate-400">{when(t.created_at)}</span></div><div className="mt-1 text-xs text-slate-500">{t.ticket_id} · {t.category} · {stageLabel(t.stage)}</div><p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-600 dark:text-slate-300">{t.message}</p><div className="mt-3 flex justify-end"><button onClick={() => void inviteFeedback(t.id)} disabled={busy || t.stage !== 'resolved'} className="text-xs font-semibold text-indigo-500 disabled:opacity-30">Request feedback</button></div></div>)}</div>
          </> : <p className="py-16 text-center text-sm text-slate-500">Select a customer to view their history.</p>}
        </section>
      </div>}

      {tab === 'analytics' && stats && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[
          ['Total tickets', stats.total, 'All saved support conversations'],
          ['Last 7 days', stats.last7Messages, 'New messages in the past week'],
          ['Last 30 days', stats.last30Messages, 'New messages in the past month'],
          ['Average response', duration(stats.averageResponseMs), 'First recorded reply time'],
          ['Resolution rate', stats.resolutionRate + '%', 'Resolved tickets / total tickets'],
          ['SLA overdue', stats.overdue, 'Open tickets past their deadline'],
          ['CSAT average', stats.satisfactionAverage ?? '—', 'Average customer score out of 5'],
          ['CSAT responses', stats.satisfactionResponses, 'Completed customer feedback forms'],
        ].map(([label, value, note]) => <div key={String(label)} className={panel + ' p-5'}><div className="text-xs text-slate-500">{label}</div><div className="mt-2 text-3xl font-semibold tabular-nums">{value}</div><div className="mt-2 text-xs text-slate-400">{note}</div></div>)}
        <div className={panel + ' p-5 sm:col-span-2 xl:col-span-3'}>
          <h2 className="font-semibold">Daily message activity</h2>
          <p className="mt-1 text-xs text-slate-500">New contact messages over the last seven days.</p>
          <div className="mt-5 grid grid-cols-7 gap-2">
            {stats.dailyActivity.map((day) => <div key={day.date} className="min-w-0 text-center">
              <div className="flex h-28 items-end justify-center rounded-lg bg-slate-50 px-1 pb-1 dark:bg-[#080D18]">
                <div title={day.count + ' messages'} className="w-full max-w-8 rounded-t-md bg-indigo-500" style={{ height: (Math.max(4, day.count / Math.max(1, ...stats.dailyActivity.map((d) => d.count)) * 100)) + '%' }} />
              </div>
              <div className="mt-2 text-[10px] text-slate-500">{new Date(day.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' })}</div>
              <div className="text-xs font-semibold tabular-nums">{day.count}</div>
            </div>)}
          </div>
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-sm font-semibold">Category breakdown</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {Object.entries(stats.categories).sort((a, b) => b[1] - a[1]).map(([category, count]) => <div key={category}>
                <div className="flex justify-between gap-3 text-xs"><span className="truncate text-slate-500">{category}</span><strong>{count}</strong></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-indigo-500" style={{ width: (count / Math.max(1, stats.total) * 100) + '%' }} /></div>
              </div>)}
              {!Object.keys(stats.categories).length && <p className="text-xs text-slate-500">No category data yet.</p>}
            </div>
          </div>
        </div>
        <div className={panel + ' p-5 sm:col-span-2 xl:col-span-3'}><h2 className="font-semibold">Workflow distribution</h2><div className="mt-4 grid gap-3 sm:grid-cols-4">{stages.map((s) => <div key={s.id} className="rounded-xl bg-slate-50 p-3 dark:bg-[#080D18]"><div className="text-xs text-slate-500">{s.label}</div><div className="mt-1 text-2xl font-semibold">{grouped[s.id].length}</div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"><div className="h-full rounded-full bg-indigo-500" style={{ width: (board.length ? grouped[s.id].length / board.length * 100 : 0) + '%' }} /></div></div>)}</div></div>
      </div>}

      {tab === 'notifications' && <form onSubmit={savePreferences} className={panel + ' max-w-3xl space-y-5 p-5'}>
        <div><h2 className="text-lg font-semibold">Email & SLA preferences</h2><p className="mt-1 text-sm text-slate-500">New public contact messages can trigger an admin email alert through your existing Resend connection.</p></div>
        {!resendConfigured && <div className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-600">Resend is not configured on the server. Email alerts will remain unavailable until its server environment variables are set.</div>}
        <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 dark:border-slate-800"><span><span className="block text-sm font-semibold">New ticket email alerts</span><span className="text-xs text-slate-500">Send an alert when a customer submits the contact form.</span></span><input type="checkbox" checked={preferences.emailNotificationsEnabled} onChange={(e) => setPreferences({ ...preferences, emailNotificationsEnabled: e.target.checked })} className="h-5 w-5 accent-indigo-600" /></label>
        <label className="block space-y-2"><span className="text-xs font-semibold text-slate-500">Notification email address</span><input type="email" required={preferences.emailNotificationsEnabled} value={preferences.notificationEmail} onChange={(e) => setPreferences({ ...preferences, notificationEmail: e.target.value })} placeholder="admin@example.com" className={control + ' w-full'} /></label>
        <label className="block space-y-2"><span className="text-xs font-semibold text-slate-500">Default first-response SLA</span><select value={preferences.slaHours} onChange={(e) => setPreferences({ ...preferences, slaHours: Number(e.target.value) })} className={control + ' w-full'}>{[4, 8, 12, 24, 48].map((h) => <option key={h} value={h}>{h} hours</option>)}</select></label>
        <div className="flex flex-wrap gap-2"><button className={primary} type="submit" disabled={busy}>Save preferences</button><button className={secondary} type="button" disabled={busy || !resendConfigured || !preferences.notificationEmail} onClick={() => void sendTestEmail()}><Send className="h-4 w-4" /> Send test email</button></div>
      </form>}

      {tab === 'activity' && <section className={panel + ' p-4'}>
        <div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold">Administrative activity</h2><p className="text-xs text-slate-500">Recent owner actions recorded by the server.</p></div><ShieldCheck className="h-5 w-5 text-indigo-500" /></div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">{(overview?.audit || []).map((a) => <div key={a.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="truncate text-sm font-semibold">{a.action}</div><div className="truncate text-xs text-slate-500">{a.actor_id} · {a.target_type} · {a.target_id}</div></div><div className="flex shrink-0 items-center gap-3 text-xs text-slate-400"><span>{a.result}</span><span>{when(a.created_at)}</span></div></div>)}
          {!overview?.audit.length && <p className="py-10 text-center text-sm text-slate-500">No activity recorded yet.</p>}
        </div>
      </section>}

      {tab === 'backup' && <section className={panel + ' max-w-3xl space-y-5 p-5'}>
        <div><h2 className="text-lg font-semibold">Backup & restore</h2><p className="mt-1 text-sm text-slate-500">Export a JSON backup of tickets, replies, customer ratings, settings and audit history.</p></div>
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"><div className="flex items-center gap-2 font-semibold"><Download className="h-4 w-4 text-indigo-500" /> Export backup</div><p className="my-2 text-xs text-slate-500">Downloads a versioned JSON file. Keep it somewhere private because it contains customer messages and email addresses.</p><button type="button" className={primary} onClick={() => void exportBackup()} disabled={busy}><ArrowDownToLine className="h-4 w-4" /> Download backup</button></div>
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"><div className="flex items-center gap-2 font-semibold"><DatabaseBackup className="h-4 w-4 text-indigo-500" /> Restore backup</div><p className="my-2 text-xs text-slate-500">Restore uses a safe merge: matching IDs are updated, new rows are added, and unrelated live rows are not deleted.</p><input type="file" accept="application/json,.json" onChange={(e) => setRestoreFile(e.target.files?.[0] || null)} className="block w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold dark:file:bg-slate-800" /><button type="button" className={secondary + ' mt-3'} onClick={() => void restoreBackup()} disabled={busy || !restoreFile}>Validate & merge backup</button></div>
        <p className="text-xs text-amber-600">Important: export a fresh backup before restoring an older file. Restore does not delete records that are absent from the backup.</p>
      </section>}

      <div className="text-right text-[10px] text-slate-400">Updated {when(overview?.generatedAt)} · Supabase-backed operations</div>
    </div>
  );
};
