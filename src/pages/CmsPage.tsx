import React, { useEffect, useState } from 'react';
import { Plus, Eye, UploadCloud, RotateCcw, Save, FileX2, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { ContentItem } from '../types/admin';

export const CmsPage: React.FC = () => {
  const [items, setItems] = useState<ContentItem[]>([]);
  const [githubWriteConfigured, setGithubWriteConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [newDraft, setNewDraft] = useState({
    title: '',
    slug: '',
    contentType: 'announcement' as ContentItem['content_type'],
    excerpt: '',
    body: '',
    featured: true,
  });

  const [editForm, setEditForm] = useState({ title: '', slug: '', excerpt: '', body: '', featured: false });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ githubWriteConfigured: boolean; items: ContentItem[] }>('/api/admin/content');
      setGithubWriteConfigured(res.githubWriteConfigured);
      setItems(res.items);
      if (selectedId) {
        const match = res.items.find((i) => i.id === selectedId);
        if (match) {
          setEditForm({
            title: match.title,
            slug: match.slug,
            excerpt: match.excerpt,
            body: match.body,
            featured: match.featured,
          });
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CMS content.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const selectItem = (item: ContentItem) => {
    setSelectedId(item.id);
    setEditForm({
      title: item.title,
      slug: item.slug,
      excerpt: item.excerpt,
      body: item.body,
      featured: item.featured,
    });
    setPreviewMode(false);
    setFeedback(null);
    setError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ id: string }>('/api/admin/content', {
        method: 'POST',
        body: JSON.stringify(newDraft),
      });
      setNewDraft({ title: '', slug: '', contentType: 'announcement', excerpt: '', body: '', featured: true });
      setShowNew(false);
      setSelectedId(res.id);
      setFeedback('Draft created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create draft.');
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedId) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ revision: number }>(`/api/admin/content/${encodeURIComponent(selectedId)}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setFeedback(`Saved draft (Revision #${res.revision}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handlePublish = async () => {
    if (!selectedId) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/content/${encodeURIComponent(selectedId)}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      const res = await apiRequest<{ commitSha: string; branch: string; deploymentRequired?: boolean; itemCount?: number }>(
        `/api/admin/content/${encodeURIComponent(selectedId)}/publish`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setFeedback(`Published to ${res.branch} (${res.commitSha.slice(0, 7)}). ${res.deploymentRequired ? 'Production deployment starts automatically; the public site updates when it is ready.' : 'The content is committed to the configured publishing branch.'}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed.');
    }
  };

  const handleUnpublish = async () => {
    if (!selectedId) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/content/${encodeURIComponent(selectedId)}/unpublish`, { method: 'POST' });
      setFeedback('Content marked unpublished.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unpublish failed.');
    }
  };

  const handleDelete = async () => {
    if (!selectedId || !selected) return;
    const confirmed = window.confirm(`Delete “${selected.title}”? This removes it from the public changelog and Admin CMS.`);
    if (!confirmed) return;
    setError(null);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/content/${encodeURIComponent(selectedId)}`, { method: 'DELETE' });
      setSelectedId(null);
      setPreviewMode(false);
      setFeedback('Content deleted and removed from the public CMS.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleRollback = async (revisionId: string) => {
    if (!selectedId) return;
    setError(null);
    try {
      const res = await apiRequest<{ restoredRevision: number; newRevision: number }>(
        `/api/admin/content/${encodeURIComponent(selectedId)}/rollback`,
        { method: 'POST', body: JSON.stringify({ revisionId }) }
      );
      setFeedback(`Rolled back to revision #${res.restoredRevision} (saved as #${res.newRevision}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    }
  };

  const selected = items.find((i) => i.id === selectedId) || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Content Management System</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage announcements, changelogs, guides, and pages with revision history and GitHub publishing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((s) => !s)}
          className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" /> New Content Draft
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreate} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5 space-y-3 text-xs">
          <div className="text-sm font-semibold">Create Content Draft</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Title"
              value={newDraft.title}
              onChange={(e) => setNewDraft({ ...newDraft, title: e.target.value })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
            <input
              type="text"
              required
              placeholder="url-slug"
              value={newDraft.slug}
              onChange={(e) => setNewDraft({ ...newDraft, slug: e.target.value })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] font-mono"
            />
            <select
              value={newDraft.contentType}
              onChange={(e) => setNewDraft({ ...newDraft, contentType: e.target.value as ContentItem['content_type'] })}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            >
              <option value="announcement">Announcement</option>
              <option value="changelog">Changelog</option>
              <option value="guide">Guide</option>
              <option value="page">Page</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Short excerpt / description"
            value={newDraft.excerpt}
            onChange={(e) => setNewDraft({ ...newDraft, excerpt: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
          <textarea
            rows={4}
            placeholder="Markdown or prose body..."
            value={newDraft.body}
            onChange={(e) => setNewDraft({ ...newDraft, body: e.target.value })}
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={newDraft.featured}
              onChange={(e) => setNewDraft({ ...newDraft, featured: e.target.checked })}
              className="h-4 w-4 accent-indigo-600"
            />
            <span>
              <span className="block font-semibold">Show on homepage</span>
              <span className="block text-[11px] text-slate-500">New published content is shown in “Latest from NOVA” by default. You can change this later.</span>
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="h-8 px-3 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="h-8 px-4 rounded bg-indigo-600 text-white font-medium cursor-pointer">
              Create Draft
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] divide-y divide-slate-100 dark:divide-slate-800/70">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading drafts...</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No CMS entries created yet.</div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectItem(item)}
                className={`w-full text-left p-4 space-y-1 cursor-pointer ${
                  selectedId === item.id ? 'bg-indigo-50/70 dark:bg-indigo-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                }`}
              >
                <div className="text-xs font-semibold">{item.title}</div>
                <div className="text-[11px] font-mono text-slate-500">
                  {item.content_type} · {item.status} · /{item.slug}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-6">
          {!selected ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Select or create a content draft to edit, preview, or publish.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="font-mono text-slate-500">
                  Status: <span className="text-slate-900 dark:text-white font-semibold">{selected.status}</span> · Author: {selected.author}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewMode((p) => !p)}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" /> {previewMode ? 'Edit' : 'Preview'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDraft}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" /> Save Draft
                  </button>
                  <button
                    type="button"
                    onClick={handlePublish}
                    className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UploadCloud className="h-3.5 w-3.5" /> Publish
                  </button>
                  {selected.status === 'published' && (
                    <button
                      type="button"
                      onClick={handleUnpublish}
                      className="h-8 px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-600 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileX2 className="h-3.5 w-3.5" /> Unpublish
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="h-8 px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-600 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>

              {!githubWriteConfigured && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Note: Publishing commits JSON content to exearpan45/Nova-Tools and requires server-side GITHUB_TOKEN. Draft saves work immediately.
                </p>
              )}

              {previewMode ? (
                <article className="prose dark:prose-invert max-w-none p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]">
                  <h2 className="text-lg font-semibold mb-1">{editForm.title}</h2>
                  {editForm.excerpt && <p className="text-slate-500 mb-4">{editForm.excerpt}</p>}
                  <div className="whitespace-pre-wrap leading-relaxed text-sm">{editForm.body}</div>
                </article>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
                    />
                    <input
                      type="text"
                      value={editForm.slug}
                      onChange={(e) => setEditForm({ ...editForm, slug: e.target.value })}
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] font-mono"
                    />
                  </div>
                  <input
                    type="text"
                    value={editForm.excerpt}
                    onChange={(e) => setEditForm({ ...editForm, excerpt: e.target.value })}
                    placeholder="Description / Excerpt"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
                  />
                  <textarea
                    rows={8}
                    value={editForm.body}
                    onChange={(e) => setEditForm({ ...editForm, body: e.target.value })}
                    className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] font-mono"
                  />
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.featured}
                      onChange={(e) => setEditForm({ ...editForm, featured: e.target.checked })}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span>
                      <span className="block font-semibold">Show on homepage</span>
                      <span className="block text-[11px] text-slate-500">When disabled, this entry stays in the full changelog but is hidden from “Latest from NOVA”. Publish the changes to sync the public site.</span>
                    </span>
                  </label>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="font-semibold mb-2">Revision History</div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selected.revisions.map((rev) => (
                    <div key={rev.id} className="flex items-center justify-between py-1.5 px-2.5 rounded border border-slate-100 dark:border-slate-800/70">
                      <span>
                        <span className="font-mono font-semibold">Rev #{rev.revision_number}</span> · {rev.title} ·{' '}
                        <span className="text-slate-400">{new Date(rev.created_at).toLocaleString()}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRollback(rev.id)}
                        className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" /> Rollback
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
