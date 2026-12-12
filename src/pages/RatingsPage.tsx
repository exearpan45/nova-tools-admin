import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Flag, RotateCcw } from 'lucide-react';
import { apiRequest } from '../api/client';
import { HorizontalBarChart } from '../components/Charts';

interface RatingItem {
  slug: string;
  name: string;
  suite: string;
  average: number;
  count: number;
  fetchedAt: string;
}

interface ModerationEntry {
  id: string;
  tool_slug: string;
  action: string;
  reason: string;
  actor_email: string;
  created_at: string;
}

interface RatingsResponse {
  source: string;
  error: string | null;
  overallAverage: number;
  totalVotes: number;
  ratedToolsCount: number;
  totalToolsCount: number;
  items: RatingItem[];
  moderationLog: ModerationEntry[];
}

interface FeedbackItem {
  id: string;
  type: 'tool' | 'website';
  tool_slug: string;
  rating: number;
  category: string;
  comment: string;
  status: string;
  page_path: string;
  device_category: string;
  created_at: string;
}

export const RatingsPage: React.FC = () => {
  const [data, setData] = useState<RatingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyRated, setOnlyRated] = useState(true);
  const [moderationReason, setModerationReason] = useState('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [feedbackConfigured, setFeedbackConfigured] = useState(true);
  const [feedbackError, setFeedbackError] = useState('');

  const load = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<RatingsResponse>(`/api/admin/ratings${refresh ? '?refresh=true' : ''}`);
      setData(res);
      try {
        const feedbackRes = await apiRequest<{ configured: boolean; items: FeedbackItem[] }>('/api/admin/feedback');
        setFeedbackConfigured(feedbackRes.configured);
        setFeedback(feedbackRes.items || []);
        setFeedbackError('');
      } catch (feedbackErr) {
        setFeedbackError(feedbackErr instanceof Error ? feedbackErr.message : 'Unable to load submitted feedback.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ratings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(false);
  }, []);

  const submitModeration = async (slug: string, action: 'flagged' | 'hidden' | 'restored' | 'reviewed') => {
    setActionBusy(true);
    try {
      await apiRequest('/api/admin/ratings/moderation', {
        method: 'POST',
        body: JSON.stringify({ toolSlug: slug, action, reason: moderationReason }),
      });
      setModerationReason('');
      setSelectedSlug(null);
      await load(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Moderation failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.items.filter((item) => {
      if (onlyRated && item.count === 0) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.slug.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, query, onlyRated]);

  const distribution = useMemo(() => {
    if (!data) return [];
    const buckets = [
      { label: '5 Stars (4.5–5.0)', value: 0, color: '#10b981' },
      { label: '4 Stars (3.5–4.4)', value: 0, color: '#6366f1' },
      { label: '3 Stars (2.5–3.4)', value: 0, color: '#06b6d4' },
      { label: '1–2 Stars (<2.5)', value: 0, color: '#f59e0b' },
    ];
    for (const i of data.items) {
      if (i.count === 0) continue;
      if (i.average >= 4.5) buckets[0].value += i.count;
      else if (i.average >= 3.5) buckets[1].value += i.count;
      else if (i.average >= 2.5) buckets[2].value += i.count;
      else buckets[3].value += i.count;
    }
    return buckets;
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ratings & Moderation</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live ratings synced from NOVA Tools community ratings API. Moderation records preserve original rating history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh All Tools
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
              <div className="text-xs text-slate-500">Weighted Average</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.overallAverage.toFixed(2)} / 5</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Total Votes</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.totalVotes.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Tools With Votes</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">
                {data.ratedToolsCount} / {data.totalToolsCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Moderation Actions</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.moderationLog.length}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
              <h2 className="text-sm font-semibold mb-4">Rating Distribution</h2>
              <HorizontalBarChart rows={distribution} valueSuffix=" votes" />
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
              <h2 className="text-sm font-semibold mb-4">Recent Moderation Audit</h2>
              {data.moderationLog.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">No moderation actions recorded yet.</div>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                  {data.moderationLog.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold">{m.tool_slug}</span> ·{' '}
                        <span className="text-indigo-600 dark:text-indigo-400">{m.action}</span>
                        {m.reason && <span className="text-slate-500"> — {m.reason}</span>}
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {new Date(m.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tool ratings..."
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-xs w-64"
              />
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={onlyRated} onChange={(e) => setOnlyRated(e.target.checked)} />
                <span>Show tools with votes only</span>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-3 px-4 font-medium">Tool</th>
                    <th className="py-3 px-4 font-medium">Suite</th>
                    <th className="py-3 px-4 font-medium text-right">Average</th>
                    <th className="py-3 px-4 font-medium text-right">Votes</th>
                    <th className="py-3 px-4 font-medium text-right">Moderation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filtered.slice(0, 40).map((item) => (
                    <tr key={item.slug} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold">{item.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">{item.slug}</div>
                      </td>
                      <td className="py-3 px-4">{item.suite}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{item.average.toFixed(2)} ★</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{item.count.toLocaleString()}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {selectedSlug === item.slug ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="Reason"
                              value={moderationReason}
                              onChange={(e) => setModerationReason(e.target.value)}
                              className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14] w-36"
                            />
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => submitModeration(item.slug, 'flagged')}
                              className="h-7 px-2 rounded bg-amber-600 text-white cursor-pointer"
                            >
                              Flag
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => submitModeration(item.slug, 'hidden')}
                              className="h-7 px-2 rounded bg-red-600 text-white cursor-pointer"
                            >
                              Hide
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => submitModeration(item.slug, 'reviewed')}
                              className="h-7 px-2 rounded bg-emerald-600 text-white cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedSlug(null)}
                              className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedSlug(item.slug)}
                              className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Flag className="h-3 w-3" /> Moderate
                            </button>
                            <button
                              type="button"
                              onClick={() => submitModeration(item.slug, 'restored')}
                              className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="Mark restored"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-500">
                        No matching tool ratings found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0D1322]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-semibold">Feedback & Comments</h2>
                <p className="mt-1 text-xs text-slate-500">Actual submissions from the NOVA Tools feedback forms.</p>
              </div>
              <span className="rounded-full bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-500">{feedback.length} submissions</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {feedbackError ? (
                <p role="alert" className="p-5 text-xs text-rose-500">{feedbackError}</p>
              ) : !feedbackConfigured ? (
                <p className="p-5 text-xs text-slate-500">Feedback storage is not connected. No sample data is shown.</p>
              ) : feedback.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">No feedback has been submitted yet.</p>
              ) : feedback.map((item) => (
                <article key={item.type + ':' + item.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-indigo-500/10 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-indigo-500">{item.type === 'tool' ? 'Tool feedback' : 'Website feedback'}</span>
                      {item.tool_slug && <span className="font-mono text-xs text-slate-500">{item.tool_slug}</span>}
                      <span className="text-xs font-semibold text-amber-500">{item.rating}/5 ★</span>
                    </div>
                    <time className="text-[11px] text-slate-500">{item.created_at ? new Date(item.created_at).toLocaleString() : 'Time unavailable'}</time>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200">{item.comment || 'No written comment was provided.'}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    {item.category && <span>Type: {item.category}</span>}
                    {item.page_path && <span>Page: {item.page_path}</span>}
                    {item.device_category && <span>Device: {item.device_category}</span>}
                    <span>Status: {item.status}</span>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
