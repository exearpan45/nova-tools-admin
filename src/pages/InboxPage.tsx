import React, { useEffect, useState } from 'react';
import { Send, Archive, MailOpen, Mail, Plus, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { ContactMessage } from '../types/admin';

export const InboxPage: React.FC = () => {
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [resendConfigured, setResendConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unread' | 'read' | 'archived'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<string | null>(null);

  const [showLogForm, setShowLogForm] = useState(false);
  const [newMsg, setNewMsg] = useState({ category: 'support', senderName: '', senderEmail: '', message: '' });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (query.trim()) params.set('q', query.trim());
      const res = await apiRequest<{ resendConfigured: boolean; messages: ContactMessage[] }>(
        `/api/admin/inbox?${params.toString()}`
      );
      setResendConfigured(res.resendConfigured);
      setMessages(res.messages);
      if (!selectedId && res.messages.length > 0) {
        setSelectedId(res.messages[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inbox.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  const selected = messages.find((m) => m.id === selectedId) || null;

  const updateStatus = async (id: string, status: 'unread' | 'read' | 'archived') => {
    try {
      await apiRequest(`/api/admin/inbox/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update message status.');
    }
  };

  const handleLogMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ id: string }>('/api/admin/inbox', {
        method: 'POST',
        body: JSON.stringify(newMsg),
      });
      setNewMsg({ category: 'support', senderName: '', senderEmail: '', message: '' });
      setShowLogForm(false);
      setSelectedId(res.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save message.');
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSendingReply(true);
    setReplyFeedback(null);
    setError(null);
    try {
      await apiRequest(`/api/admin/inbox/${encodeURIComponent(selected.id)}/reply`, {
        method: 'POST',
        body: JSON.stringify({
          subject: replySubject || `Re: [${selected.ticket_id}] NOVA Tools Inquiry`,
          body: replyBody,
        }),
      });
      setReplyBody('');
      setReplySubject('');
      setReplyFeedback('Reply dispatched via Resend and recorded.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reply delivery failed.');
      await load();
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Contact Inbox</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Private administrative inbox with database persistence and Resend reply tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowLogForm((v) => !v)}
          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" /> Record Incoming Message
        </button>
      </div>

      {!resendConfigured && (
        <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex items-start gap-3 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-900 dark:text-amber-200">Resend API key not configured:</span>{' '}
            <span className="text-amber-800 dark:text-amber-300/90">
              Messages are stored safely in the admin database, and outgoing replies require <code className="font-mono">RESEND_API_KEY</code>.
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {replyFeedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
          {replyFeedback}
        </div>
      )}

      {showLogForm && (
        <form
          onSubmit={handleLogMessage}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5 space-y-3 text-xs"
        >
          <div className="font-semibold text-sm">Record External Contact Message</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              placeholder="Sender Name"
              value={newMsg.senderName}
              onChange={(e) => setNewMsg({ ...newMsg, senderName: e.target.value })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
            <input
              type="email"
              required
              placeholder="Sender Email"
              value={newMsg.senderEmail}
              onChange={(e) => setNewMsg({ ...newMsg, senderEmail: e.target.value })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
            <select
              value={newMsg.category}
              onChange={(e) => setNewMsg({ ...newMsg, category: e.target.value })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            >
              <option value="support">Support</option>
              <option value="bug">Bug Report</option>
              <option value="feature">Feature Request</option>
              <option value="privacy">Privacy / Legal</option>
            </select>
          </div>
          <textarea
            rows={3}
            required
            minLength={10}
            placeholder="Message body (min 10 characters)"
            value={newMsg.message}
            onChange={(e) => setNewMsg({ ...newMsg, message: e.target.value })}
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowLogForm(false)} className="h-8 px-3 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="h-8 px-4 rounded bg-indigo-600 text-white font-medium cursor-pointer">
              Save Message
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] overflow-hidden flex flex-col">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
              className="flex gap-2"
            >
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search sender, ticket, content..."
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-xs"
              />
              <button type="submit" className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer">
                Search
              </button>
            </form>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#070B14]">
              {(['all', 'unread', 'read', 'archived'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`flex-1 py-1 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    statusFilter === st ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[520px] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading messages...</div>
            ) : messages.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No contact messages recorded in this view. Configure <code className="font-mono">/api/contact/ingest</code> on NOVA Tools or record incoming correspondence above.
              </div>
            ) : (
              messages.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedId(m.id)}
                  className={`w-full text-left p-4 space-y-1 transition-colors cursor-pointer ${
                    selectedId === m.id ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`truncate ${m.status === 'unread' ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-600 dark:text-slate-300'}`}>
                      {m.sender_name || m.sender_email}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">{m.ticket_id}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {m.category} · {m.status} · {new Date(m.created_at).toLocaleDateString()}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{m.message}</p>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Detail */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-6">
          {!selected ? (
            <div className="h-full min-h-[320px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Select a message to inspect details and reply.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-base font-semibold">{selected.sender_name || selected.sender_email}</div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                    {selected.sender_email} · {selected.ticket_id} · {selected.category}
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  {selected.status !== 'read' ? (
                    <button
                      type="button"
                      onClick={() => updateStatus(selected.id, 'read')}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MailOpen className="h-3.5 w-3.5" /> Mark Read
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateStatus(selected.id, 'unread')}
                      className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Mail className="h-3.5 w-3.5" /> Mark Unread
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => updateStatus(selected.id, 'archived')}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" /> Archive
                  </button>
                </div>
              </div>

              <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {selected.message}
              </div>

              {selected.replies.length > 0 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-semibold text-slate-500">Reply History</div>
                  {selected.replies.map((r) => (
                    <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{r.subject}</span>
                        <span className={`font-mono ${r.delivery_status === 'sent' ? 'text-emerald-500' : 'text-red-500'}`}>
                          {r.delivery_status}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">{r.body}</p>
                      {r.error_detail && <p className="text-red-500 font-mono text-[11px]">{r.error_detail}</p>}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleSendReply} className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="font-semibold">Reply via Resend</div>
                <input
                  type="text"
                  placeholder={`Re: [${selected.ticket_id}] NOVA Tools Inquiry`}
                  value={replySubject}
                  onChange={(e) => setReplySubject(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
                />
                <textarea
                  rows={4}
                  required
                  minLength={5}
                  placeholder="Write your reply..."
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
                />
                <button
                  type="submit"
                  disabled={sendingReply}
                  className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" /> {sendingReply ? 'Sending...' : 'Send Reply'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
