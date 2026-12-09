import React, { useEffect, useMemo, useState } from 'react';
import {
  Send, Archive, MailOpen, Mail, Plus, AlertTriangle, RefreshCw, Download,
  Search, Tag, StickyNote, Clock3, CheckSquare, Square, Save, Trash2,
  FileText, Inbox, MessageCircle, X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import type { ContactMessage, ContactReplyTemplate } from '../types/admin';

type StatusFilter = 'all' | 'unread' | 'read' | 'archived';
type Priority = 'low' | 'normal' | 'high' | 'urgent';
type InboxStats = {
  total: number; unread: number; urgent: number; waiting: number; replied: number;
  averageResponseMs: number | null; categories: Record<string, number>; dailyActivity: Array<{ date: string; count: number }>;
};

const fieldClass = 'h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B14] px-3 text-xs text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500';
const buttonClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer';
const priorityClass: Record<Priority, string> = {
  low: 'border-slate-300 text-slate-500 dark:border-slate-700',
  normal: 'border-sky-300 text-sky-600 dark:border-sky-800 dark:text-sky-300',
  high: 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300',
  urgent: 'border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300',
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
}
function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return minutes + 'm';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ' + (minutes % 60) + 'm';
  return Math.floor(hours / 24) + 'd ' + (hours % 24) + 'h';
}
function csvCell(value: unknown): string {
  return '"' + String(value ?? '').replace(/"/g, '""') + '"';
}

export const InboxPage: React.FC = () => {
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [stats, setStats] = useState<InboxStats>({ total: 0, unread: 0, urgent: 0, waiting: 0, replied: 0, averageResponseMs: null, categories: {}, dailyActivity: [] });
  const [templates, setTemplates] = useState<ContactReplyTemplate[]>([]);
  const [resendConfigured, setResendConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [replyFilter, setReplyFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showLogForm, setShowLogForm] = useState(false);
  const [showTemplateManager, setShowTemplateManager] = useState(false);
  const [newMsg, setNewMsg] = useState({ category: 'General enquiry', subject: '', priority: 'normal' as Priority, senderName: '', senderEmail: '', message: '' });
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [templateDraft, setTemplateDraft] = useState({ name: '', category: 'General', subject: '', body: '' });
  const [savingTemplate, setSavingTemplate] = useState(false);

  const load = async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('status', statusFilter);
      if (query.trim()) params.set('q', query.trim());
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (replyFilter !== 'all') params.set('replied', replyFilter);
      if (dateFilter !== 'all') params.set('date', dateFilter);
      const res = await apiRequest<{ resendConfigured: boolean; messages: ContactMessage[]; stats: InboxStats }>(
        '/api/admin/inbox?' + params.toString()
      );
      setResendConfigured(res.resendConfigured);
      setMessages(res.messages || []);
      setStats(res.stats || { total: 0, unread: 0, urgent: 0, waiting: 0, replied: 0, averageResponseMs: null, categories: {}, dailyActivity: [] });
      setSelectedId((current) => current && res.messages.some((m) => m.id === current) ? current : (res.messages[0]?.id || null));
      setSelectedIds((current) => current.filter((id) => res.messages.some((m) => m.id === id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inbox.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadTemplates = async () => {
    try {
      const res = await apiRequest<{ templates: ContactReplyTemplate[] }>('/api/admin/inbox/templates');
      setTemplates(res.templates || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reply templates.');
    }
  };

  useEffect(() => { void load(); }, [statusFilter, priorityFilter, categoryFilter, replyFilter, dateFilter]);
  useEffect(() => { void loadTemplates(); }, []);
  useEffect(() => {
    const id = window.setInterval(() => { void load(true); }, 30000);
    return () => window.clearInterval(id);
  }, [query, priorityFilter, categoryFilter, replyFilter, dateFilter, statusFilter]);

  const selected = messages.find((m) => m.id === selectedId) || null;
  const categories = useMemo(() => Array.from(new Set(messages.map((m) => m.category))).sort(), [messages]);
  const allVisibleSelected = messages.length > 0 && messages.every((m) => selectedIds.includes(m.id));

  useEffect(() => {
    setTagDraft(selected?.tags?.join(', ') || '');
    setReplySubject(selected ? 'Re: [' + selected.ticket_id + '] ' + (selected.subject || 'NOVA Tools Inquiry') : '');
    setReplyBody('');
    setNoteDraft('');
  }, [selectedId]);

  const updateMessage = async (id: string, patch: Record<string, unknown>, success?: string) => {
    setError(null); setFeedback(null);
    try {
      await apiRequest('/api/admin/inbox/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(patch) });
      if (success) setFeedback(success);
      await load(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update message.'); }
  };

  const updateStatus = (id: string, status: StatusFilter) => {
    if (status !== 'all') void updateMessage(id, { status }, 'Message status updated.');
  };

  const handleLogMessage = async (event: React.FormEvent) => {
    event.preventDefault(); setError(null);
    try {
      const res = await apiRequest<{ id: string }>('/api/admin/inbox', {
        method: 'POST',
        body: JSON.stringify({ ...newMsg, senderName: newMsg.senderName, senderEmail: newMsg.senderEmail, message: newMsg.message }),
      });
      setNewMsg({ category: 'General enquiry', subject: '', priority: 'normal', senderName: '', senderEmail: '', message: '' });
      setShowLogForm(false); setSelectedId(res.id); setFeedback('Message recorded in the inbox.');
      await load(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save message.'); }
  };

  const handleSendReply = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected) return;
    setSendingReply(true); setFeedback(null); setError(null);
    try {
      await apiRequest('/api/admin/inbox/' + encodeURIComponent(selected.id) + '/reply', {
        method: 'POST', body: JSON.stringify({ subject: replySubject, body: replyBody }),
      });
      setReplyBody(''); setFeedback('Reply sent and recorded.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply delivery failed.');
      await load(true);
    } finally { setSendingReply(false); }
  };

  const addInternalNote = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selected || noteDraft.trim().length < 2) return;
    try {
      await apiRequest('/api/admin/inbox/' + encodeURIComponent(selected.id) + '/notes', {
        method: 'POST', body: JSON.stringify({ note: noteDraft }),
      });
      setNoteDraft(''); setFeedback('Private note saved.'); await load(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save note.'); }
  };

  const bulkUpdate = async (action: 'read' | 'unread' | 'archived' | 'delete', targetIds: string[] = selectedIds) => {
    if (!targetIds.length) return;
    if (action === 'delete' && !window.confirm('Permanently delete ' + targetIds.length + ' selected message(s) and their reply history? This cannot be undone.')) return;
    try {
      await apiRequest('/api/admin/inbox/bulk', { method: 'POST', body: JSON.stringify({ ids: targetIds, action }) });
      setSelectedIds([]);
      setFeedback(action === 'delete' ? targetIds.length + ' message(s) permanently deleted.' : targetIds.length + ' message(s) updated.');
      await load(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Inbox bulk action failed.'); }
  };

  const exportCsv = () => {
    const rows = [
      ['Ticket', 'Date', 'Name', 'Email', 'Category', 'Subject', 'Priority', 'Status', 'Tags', 'Message', 'Reply status'],
      ...messages.map((m) => [m.ticket_id, m.created_at, m.sender_name, m.sender_email, m.category, m.subject, m.priority, m.status, (m.tags || []).join('; '), m.message, m.replies.some((r) => r.delivery_status === 'sent') ? 'Replied' : 'Waiting']),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'nova-contact-inbox-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  };

  const saveTags = () => {
    if (!selected) return;
    const tags = Array.from(new Set(tagDraft.split(',').map((tag) => tag.trim()).filter(Boolean))).slice(0, 10);
    void updateMessage(selected.id, { tags }, 'Tags saved.');
  };

  const saveTemplate = async (event: React.FormEvent) => {
    event.preventDefault(); setSavingTemplate(true);
    try {
      const next = [...templates, { id: crypto.randomUUID(), ...templateDraft }];
      const res = await apiRequest<{ templates: ContactReplyTemplate[] }>('/api/admin/inbox/templates', {
        method: 'PUT', body: JSON.stringify({ templates: next }),
      });
      setTemplates(res.templates); setTemplateDraft({ name: '', category: 'General', subject: '', body: '' });
      setFeedback('Reply template saved.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save template.'); }
    finally { setSavingTemplate(false); }
  };

  const deleteTemplate = async (id: string) => {
    const next = templates.filter((t) => t.id !== id);
    try {
      const res = await apiRequest<{ templates: ContactReplyTemplate[] }>('/api/admin/inbox/templates', { method: 'PUT', body: JSON.stringify({ templates: next }) });
      setTemplates(res.templates); setFeedback('Template removed.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not remove template.'); }
  };

  const applyTemplate = (id: string) => {
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    setReplySubject(template.subject); setReplyBody(template.body);
  };

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight">Contact Inbox</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Customer conversations, private notes, priorities and Resend reply tracking. Auto-refreshes every 30 seconds.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void load()} className={buttonClass}><RefreshCw className={'h-3.5 w-3.5 ' + (refreshing ? 'animate-spin' : '')} /> Refresh</button>
          <button type="button" onClick={exportCsv} className={buttonClass}><Download className="h-3.5 w-3.5" /> Export CSV</button>
          <button type="button" onClick={() => setShowTemplateManager((v) => !v)} className={buttonClass}><FileText className="h-3.5 w-3.5" /> Templates</button>
          <button type="button" onClick={() => setShowLogForm((v) => !v)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-500"><Plus className="h-3.5 w-3.5" /> Record Message</button>
        </div>
      </div>

      {!resendConfigured && <div className="flex items-start gap-3 rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20 p-4 text-xs">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div><strong className="text-amber-900 dark:text-amber-200">Resend is not configured.</strong><span className="text-amber-800 dark:text-amber-300/90"> Incoming messages will still be stored, but outgoing replies need a valid RESEND_API_KEY.</span></div>
      </div>}
      {error && <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">{error}</div>}
      {feedback && <div role="status" className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">{feedback}</div>}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {[
          { label: 'All messages', value: stats.total, icon: Inbox },
          { label: 'Unread', value: stats.unread, icon: Mail },
          { label: 'Urgent', value: stats.urgent, icon: AlertTriangle },
          { label: 'Awaiting reply', value: stats.waiting, icon: Clock3 },
          { label: 'Avg. response', value: formatDuration(stats.averageResponseMs), icon: MessageCircle },
        ].map((item) => <div key={item.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-3.5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400"><span>{item.label}</span><item.icon className="h-4 w-4 opacity-70" /></div>
          <div className="mt-2 text-xl font-semibold tabular-nums">{item.value}</div>
        </div>)}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-xs font-semibold">Message activity · last 7 days</h2><span className="text-[10px] text-slate-400">Incoming messages</span></div>
          <div className="flex h-24 items-end gap-2">
            {(stats.dailyActivity || []).map((day) => {
              const max = Math.max(1, ...(stats.dailyActivity || []).map((item) => item.count));
              const height = Math.max(5, Math.round((day.count / max) * 100));
              return <div key={day.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={day.count + ' messages'}>
                <span className="text-[10px] tabular-nums text-slate-500">{day.count}</span>
                <div className="w-full rounded-t-md bg-indigo-500/80" style={{ height: height + '%' }} />
                <span className="text-[9px] text-slate-400">{new Date(day.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short' })}</span>
              </div>;
            })}
          </div>
        </section>
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
          <div className="mb-3 text-xs font-semibold">Top contact categories</div>
          <div className="space-y-2.5">
            {Object.entries(stats.categories || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, count]) => {
              const max = Math.max(1, ...Object.values(stats.categories || {}));
              return <div key={name} className="space-y-1"><div className="flex justify-between gap-2 text-[10px]"><span className="truncate text-slate-500">{name}</span><span className="tabular-nums text-slate-400">{count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-indigo-500" style={{ width: Math.round((count / max) * 100) + '%' }} /></div></div>;
            })}
            {Object.keys(stats.categories || {}).length === 0 && <p className="text-xs text-slate-400">No category data yet.</p>}
          </div>
        </section>
      </div>

      {showLogForm && <form onSubmit={handleLogMessage} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
        <div className="text-sm font-semibold">Record an external message</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <input required value={newMsg.senderName} onChange={(e) => setNewMsg({ ...newMsg, senderName: e.target.value })} placeholder="Sender name" className={fieldClass} />
          <input required type="email" value={newMsg.senderEmail} onChange={(e) => setNewMsg({ ...newMsg, senderEmail: e.target.value })} placeholder="Sender email" className={fieldClass} />
          <select value={newMsg.category} onChange={(e) => setNewMsg({ ...newMsg, category: e.target.value })} className={fieldClass}>
            {['General enquiry', 'Technical Support', 'Bug Report', 'Feature Request', 'Partnership', 'Privacy / Legal'].map((v) => <option key={v}>{v}</option>)}
          </select>
          <select value={newMsg.priority} onChange={(e) => setNewMsg({ ...newMsg, priority: e.target.value as Priority })} className={fieldClass}>
            {(['low', 'normal', 'high', 'urgent'] as Priority[]).map((v) => <option key={v} value={v}>{v.toUpperCase()} priority</option>)}
          </select>
        </div>
        <input value={newMsg.subject} onChange={(e) => setNewMsg({ ...newMsg, subject: e.target.value })} placeholder="Subject (optional)" className={fieldClass} />
        <textarea required minLength={10} maxLength={5000} rows={3} value={newMsg.message} onChange={(e) => setNewMsg({ ...newMsg, message: e.target.value })} placeholder="Message (minimum 10 characters)" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B14] p-3 text-xs outline-none focus:border-indigo-500" />
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setShowLogForm(false)} className={buttonClass}>Cancel</button><button type="submit" className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white">Save message</button></div>
      </form>}

      {showTemplateManager && <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4 space-y-4">
        <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Saved reply templates</h2><p className="mt-1 text-xs text-slate-500">Reusable responses are stored in the admin database.</p></div><button type="button" onClick={() => setShowTemplateManager(false)} className={buttonClass}><X className="h-3.5 w-3.5" /> Close</button></div>
        <div className="flex flex-wrap gap-2">{templates.map((t) => <div key={t.id} className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"><span className="font-medium">{t.name}</span><button type="button" onClick={() => deleteTemplate(t.id)} title="Delete template" className="text-rose-500"><X className="h-3.5 w-3.5" /></button></div>)}{templates.length === 0 && <p className="text-xs text-slate-500">No templates saved yet.</p>}</div>
        <form onSubmit={saveTemplate} className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <input required value={templateDraft.name} onChange={(e) => setTemplateDraft({ ...templateDraft, name: e.target.value })} placeholder="Template name" className={fieldClass} />
          <input value={templateDraft.category} onChange={(e) => setTemplateDraft({ ...templateDraft, category: e.target.value })} placeholder="Category" className={fieldClass} />
          <input required value={templateDraft.subject} onChange={(e) => setTemplateDraft({ ...templateDraft, subject: e.target.value })} placeholder="Email subject" className={fieldClass + ' md:col-span-2'} />
          <textarea required minLength={5} rows={3} value={templateDraft.body} onChange={(e) => setTemplateDraft({ ...templateDraft, body: e.target.value })} placeholder="Reply template body" className="md:col-span-2 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B14] p-3 text-xs" />
          <div className="md:col-span-2 flex justify-end"><button disabled={savingTemplate} className="h-9 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white disabled:opacity-50"><Save className="mr-1 inline h-3.5 w-3.5" />{savingTemplate ? 'Saving…' : 'Save template'}</button></div>
        </form>
      </div>}

      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] xl:col-span-5">
          <div className="space-y-3 border-b border-slate-200 dark:border-slate-800 p-3">
            <form onSubmit={(e) => { e.preventDefault(); void load(); }} className="flex gap-2">
              <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, ticket, subject…" className={fieldClass + ' pl-9'} /></div>
              <button type="submit" className={buttonClass}>Search</button>
            </form>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className={fieldClass}><option value="all">All statuses</option><option value="unread">Unread</option><option value="read">Read</option><option value="archived">Archived</option></select>
              <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className={fieldClass}><option value="all">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={fieldClass}><option value="all">All categories</option>{categories.map((v) => <option key={v} value={v}>{v}</option>)}</select>
              <select value={replyFilter} onChange={(e) => setReplyFilter(e.target.value)} className={fieldClass}><option value="all">All replies</option><option value="waiting">Waiting</option><option value="replied">Replied</option></select>
              <select value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={fieldClass}><option value="all">Any date</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setSelectedIds(allVisibleSelected ? [] : messages.map((m) => m.id))} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-indigo-500">{allVisibleSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />} Select all visible</button>
              <span className="text-[11px] text-slate-400">{messages.length} shown · {selectedIds.length} selected</span>
            </div>
            {selectedIds.length > 0 && <div className="flex flex-wrap gap-2 rounded-lg bg-slate-50 dark:bg-[#070B14] p-2">
              <button type="button" onClick={() => void bulkUpdate('read')} className={buttonClass}>Mark read</button>
              <button type="button" onClick={() => void bulkUpdate('unread')} className={buttonClass}>Mark unread</button>
              <button type="button" onClick={() => void bulkUpdate('archived')} className={buttonClass}><Archive className="h-3.5 w-3.5" /> Archive</button>
              <button type="button" onClick={() => void bulkUpdate('delete')} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/30"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
              <button type="button" onClick={() => setSelectedIds([])} className={buttonClass}>Clear</button>
            </div>}
          </div>
          <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
            {loading ? <div className="p-10 text-center text-xs text-slate-500">Loading messages…</div> : messages.length === 0 ? <div className="p-10 text-center text-xs text-slate-500">No messages match these filters.</div> : messages.map((m) => (
              <div key={m.id} className={'flex gap-2 p-3 transition-colors ' + (selectedId === m.id ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40')}>
                <button type="button" aria-label={'Select ' + m.ticket_id} onClick={() => setSelectedIds((current) => current.includes(m.id) ? current.filter((id) => id !== m.id) : [...current, m.id])} className="mt-1 h-5 w-5 shrink-0 text-slate-400">{selectedIds.includes(m.id) ? <CheckSquare className="h-4 w-4 text-indigo-500" /> : <Square className="h-4 w-4" />}</button>
                <button type="button" onClick={() => setSelectedId(m.id)} className="min-w-0 flex-1 space-y-1.5 text-left">
                  <div className="flex items-start justify-between gap-2"><span className={'truncate text-xs ' + (m.status === 'unread' ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-600 dark:text-slate-300')}>{m.sender_name || m.sender_email}</span><span className="shrink-0 font-mono text-[10px] text-slate-400">{m.ticket_id}</span></div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500"><span>{m.category}</span><span>·</span><span>{new Date(m.created_at).toLocaleDateString()}</span><span className={'rounded-full border px-1.5 py-0.5 ' + priorityClass[m.priority || 'normal']}>{(m.priority || 'normal').toUpperCase()}</span>{m.status === 'unread' && <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">NEW</span>}</div>
                  <div className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">{m.subject || 'No subject'}</div>
                  <p className="line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">{m.message}</p>
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] xl:col-span-7">
          {!selected ? <div className="flex min-h-[380px] items-center justify-center text-xs text-slate-500">Select a message to inspect the conversation.</div> : <div className="space-y-5 p-4 sm:p-5">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 dark:border-slate-800 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0"><div className="text-base font-semibold">{selected.subject || 'No subject'}</div><div className="mt-1 break-all text-xs text-slate-500">{selected.sender_name || 'Visitor'} · {selected.sender_email}</div><div className="mt-1 font-mono text-[11px] text-slate-400">{selected.ticket_id} · {formatDate(selected.created_at)} · <span className="capitalize">{selected.delivery_status.replace(/_/g, ' ')}</span></div></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => updateStatus(selected.id, selected.status === 'read' ? 'unread' : 'read')} className={buttonClass}>{selected.status === 'read' ? <Mail className="h-3.5 w-3.5" /> : <MailOpen className="h-3.5 w-3.5" />}{selected.status === 'read' ? 'Mark unread' : 'Mark read'}</button>
                <button type="button" onClick={() => updateStatus(selected.id, 'archived')} className={buttonClass}><Archive className="h-3.5 w-3.5" /> Archive</button>
                <button type="button" onClick={() => void bulkUpdate('delete', [selected.id])} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/30"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs text-slate-500">Priority<select value={selected.priority || 'normal'} onChange={(e) => void updateMessage(selected.id, { priority: e.target.value }, 'Priority updated.')} className={fieldClass}>{(['low', 'normal', 'high', 'urgent'] as Priority[]).map((p) => <option key={p} value={p}>{p.toUpperCase()}</option>)}</select></label>
              <label className="space-y-1 text-xs text-slate-500">Tags (comma separated)<div className="flex gap-2"><input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="bug, support, follow-up" className={fieldClass} /><button type="button" onClick={saveTags} className={buttonClass}><Tag className="h-3.5 w-3.5" /> Save</button></div></label>
            </div>
            {selected.tags?.length > 0 && <div className="flex flex-wrap gap-1.5">{selected.tags.map((tag) => <span key={tag} className="rounded-full bg-indigo-50 px-2 py-1 text-[10px] text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{tag}</span>)}</div>}
            <div className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-800 dark:text-slate-200">{selected.message}</div>

            {(selected.customer_history || []).length > 0 && <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-500">Previous conversations from this email <span className="font-normal">· {(selected.customer_history || []).length}</span></div>
              {(selected.customer_history || []).map((item) => <div key={item.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{item.subject || item.ticket_id}</span><span className="text-[10px] text-slate-400">{formatDate(item.created_at)}</span></div>
                <div className="mt-1 text-[10px] text-slate-500">{item.ticket_id} · {item.category} · {item.status}</div>
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{item.message}</p>
              </div>)}
            </div>}

            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs font-semibold"><StickyNote className="h-4 w-4 text-amber-500" /> Private internal notes <span className="font-normal text-slate-400">· only visible in admin</span></div>
              {(selected.internal_notes || []).map((note) => <div key={note.id} className="rounded-lg border border-amber-200/70 bg-amber-50/60 p-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/20"><div className="mb-1 flex flex-wrap justify-between gap-2 text-[10px] text-amber-800 dark:text-amber-300"><span>{note.author}</span><span>{formatDate(note.created_at)}</span></div><p className="whitespace-pre-wrap text-slate-700 dark:text-slate-200">{note.note}</p></div>)}
              <form onSubmit={addInternalNote} className="flex flex-col gap-2 sm:flex-row"><input value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} minLength={2} maxLength={2000} placeholder="Add a private note…" className={fieldClass + ' flex-1'} /><button type="submit" disabled={noteDraft.trim().length < 2} className={buttonClass}><Plus className="h-3.5 w-3.5" /> Add note</button></form>
            </div>

            <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-500">Conversation history</div>
              {(selected.replies || []).length === 0 ? <p className="text-xs text-slate-400">No replies have been sent yet.</p> : selected.replies.map((reply) => <div key={reply.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{reply.subject}</span><span className={'rounded-full px-2 py-1 text-[10px] ' + (reply.delivery_status === 'sent' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300')}>{reply.delivery_status}</span></div><p className="whitespace-pre-wrap text-slate-600 dark:text-slate-300">{reply.body}</p><div className="text-[10px] text-slate-400">{reply.sent_by} · {formatDate(reply.created_at)}</div>{reply.error_detail && <p className="break-words text-rose-500">{reply.error_detail}</p>}</div>)}
            </div>

            <form onSubmit={handleSendReply} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="text-xs font-semibold">Reply via Resend</div><select defaultValue="" onChange={(e) => applyTemplate(e.target.value)} className={fieldClass + ' sm:max-w-[230px]'}><option value="">Use a saved template…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
              <input required value={replySubject} onChange={(e) => setReplySubject(e.target.value)} placeholder="Email subject" className={fieldClass} />
              <textarea required minLength={5} maxLength={5000} rows={5} value={replyBody} onChange={(e) => setReplyBody(e.target.value)} placeholder="Write your response…" className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B14] p-3 text-xs outline-none focus:border-indigo-500" />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><span className="text-[10px] text-slate-400">To: {selected.sender_email} · Delivery is recorded in the timeline.</span><button type="submit" disabled={sendingReply || replyBody.trim().length < 5} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"><Send className="h-3.5 w-3.5" />{sendingReply ? 'Sending…' : 'Send reply'}</button></div>
            </form>
          </div>}
        </section>
      </div>
    </div>
  );
};
