import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Eye, EyeOff, ArrowUp, ArrowDown, ExternalLink, History, RotateCcw, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { NovaCategory } from '../types/admin';

export const CategoriesPage: React.FC = () => {
  const [categories, setCategories] = useState<NovaCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newCat, setNewCat] = useState({ id: '', name: '', description: '', icon: 'Layers', accentColor: '#6366f1' });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ name: '', description: '', icon: 'Layers', accentColor: '#6366f1' });
  const [historyFor, setHistoryFor] = useState<NovaCategory | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; actor: string; createdAt: string; action?: string }>>([]);
  const [historyBusy, setHistoryBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ categories: NovaCategory[] }>('/api/admin/categories');
      setCategories(res.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load categories.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ ...newCat, sortOrder: categories.length }),
      });
      setNewCat({ id: '', name: '', description: '', icon: 'Layers', accentColor: '#6366f1' });
      setFeedback('Category created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category.');
    }
  };

  const handleUpdate = async (cat: NovaCategory, patch: Partial<NovaCategory>) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/categories/${encodeURIComponent(cat.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: patch.name ?? cat.name,
          description: patch.description ?? cat.description,
          icon: patch.icon ?? cat.icon,
          accentColor: patch.accentColor ?? cat.accentColor,
          sortOrder: patch.sortOrder ?? cat.sortOrder,
          visible: patch.visible ?? cat.visible,
        }),
      });
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const openHistory = async (cat: NovaCategory) => {
    setHistoryFor(cat); setHistory([]); setHistoryBusy(true);
    try {
      const result = await apiRequest<{ revisions: Array<{ id: string; actor: string; createdAt: string; action?: string }> }>(`/api/admin/categories/${encodeURIComponent(cat.id)}/revisions`);
      setHistory(result.revisions || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load category history.'); }
    finally { setHistoryBusy(false); }
  };

  const restoreCategory = async (revisionId: string) => {
    if (!historyFor || !window.confirm('Restore this earlier suite configuration? The current version will remain in history.')) return;
    setHistoryBusy(true); setError(null);
    try {
      await apiRequest(`/api/admin/categories/${encodeURIComponent(historyFor.id)}/rollback/${encodeURIComponent(revisionId)}`, { method: 'POST' });
      setFeedback('Previous suite configuration restored. Public deployment is rebuilding.');
      await openHistory(historyFor); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore suite configuration.'); }
    finally { setHistoryBusy(false); }
  };

  const handleDelete = async (cat: NovaCategory) => {
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/categories/${encodeURIComponent(cat.id)}`, { method: 'DELETE' });
      setFeedback(`Deleted category ${cat.name}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete category.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Suites & Categories</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Manage the 12 core NOVA Tools suites and custom groupings. Categories with assigned tools are protected from deletion.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Create Category */}
      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end text-xs"
      >
        <div>
          <label className="block font-medium mb-1">Slug ID</label>
          <input
            type="text"
            required
            placeholder="ai-utilities"
            value={newCat.id}
            onChange={(e) => setNewCat({ ...newCat, id: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] font-mono"
          />
        </div>
        <div>
          <label className="block font-medium mb-1">Display Name</label>
          <input
            type="text"
            required
            placeholder="AI Utilities"
            value={newCat.name}
            onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
        </div>
        <div className="lg:col-span-2">
          <label className="block font-medium mb-1">Description</label>
          <input
            type="text"
            placeholder="Concise description of suite tools"
            value={newCat.description}
            onChange={(e) => setNewCat({ ...newCat, description: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
        </div>
        <button
          type="submit"
          className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" /> Add Category
        </button>
      </form>

      {/* Category Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Order</th>
                <th className="py-3 px-4 font-medium">Suite</th>
                <th className="py-3 px-4 font-medium">Description</th>
                <th className="py-3 px-4 font-medium text-right">Tools</th>
                <th className="py-3 px-4 font-medium">Visibility</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Loading categories...
                  </td>
                </tr>
              ) : (
                categories.map((cat, idx) => (
                  <tr key={cat.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleUpdate(cat, { sortOrder: Math.max(0, cat.sortOrder - 1) })}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                          aria-label="Move up"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <span>{cat.sortOrder + 1}</span>
                        <button
                          type="button"
                          disabled={idx === categories.length - 1}
                          onClick={() => handleUpdate(cat, { sortOrder: cat.sortOrder + 1 })}
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                          aria-label="Move down"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {editingId === cat.id ? (
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                        />
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{cat.name}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {cat.id} · {cat.icon}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-md text-slate-600 dark:text-slate-300">
                      {editingId === cat.id ? (
                        <input
                          type="text"
                          value={editForm.description}
                          onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                          className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070B14]"
                        />
                      ) : (
                        cat.description
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{cat.toolCount}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleUpdate(cat, { visible: !cat.visible })}
                        className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                      >
                        {cat.visible ? <Eye className="h-3.5 w-3.5 text-emerald-500" /> : <EyeOff className="h-3.5 w-3.5 text-slate-400" />}
                        {cat.visible ? 'Visible' : 'Hidden'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {editingId === cat.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleUpdate(cat, editForm)}
                              className="h-7 px-2.5 rounded bg-indigo-600 text-white cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(cat.id);
                                setEditForm({
                                  name: cat.name,
                                  description: cat.description,
                                  icon: cat.icon,
                                  accentColor: cat.accentColor,
                                });
                              }}
                              className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Edit
                            </button>
                            {!cat.isCustom && <button type="button" onClick={() => void openHistory(cat)} className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 text-slate-500 hover:text-indigo-500" aria-label={`View history for ${cat.name}`}><History className="h-3 w-3" /> History</button>}
                            <a
                              href={`https://nova-tools-dun.vercel.app/categories`}
                              target="_blank"
                              rel="noreferrer"
                              className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center text-slate-500 hover:text-slate-900 dark:hover:text-white"
                              aria-label="Preview categories page"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            {cat.isCustom && (
                              <button
                                type="button"
                                onClick={() => handleDelete(cat)}
                                className="h-7 px-2 rounded border border-red-200 dark:border-red-900/50 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                aria-label="Delete category"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      {historyFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <section className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-[#0D1322]">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-base font-semibold">Suite version history</h2><p className="text-xs text-slate-500">{historyFor.name} · {historyFor.id}</p></div>
              <button type="button" onClick={() => setHistoryFor(null)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close history"><X className="h-4 w-4" /></button>
            </div>
            {historyBusy && history.length === 0 ? <p className="py-8 text-center text-xs text-slate-500">Loading history…</p> :
              history.length === 0 ? <p className="py-8 text-center text-xs text-slate-500">No published suite revisions yet.</p> :
              <div className="mt-4 max-h-[55vh] space-y-2 overflow-y-auto">
                {history.map((revision) => <div key={revision.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div><div className="text-xs font-semibold">{revision.action === 'rollback' ? 'Rollback point' : 'Published version'}</div><div className="mt-1 text-[11px] text-slate-500">{new Date(revision.createdAt).toLocaleString()} · {revision.actor}</div></div>
                  <button type="button" disabled={historyBusy} onClick={() => void restoreCategory(revision.id)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-700 disabled:opacity-50 dark:border-amber-800 dark:text-amber-300"><RotateCcw className="h-3 w-3" /> Restore</button>
                </div>)}
              </div>}
          </section>
        </div>
      )}
    </div>
  );
};
