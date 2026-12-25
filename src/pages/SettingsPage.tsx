import React, { useEffect, useState } from 'react';
import { Save, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api/client';

interface SiteSettings {
  siteName: string;
  siteDescription: string;
  publicUrl: string;
  logoUrl: string;
  contactEmail: string;
  githubRepoUrl: string;
  announcementBanner: { enabled: boolean; text: string; linkUrl: string };
  homepageContentFeedEnabled: boolean;
  maintenanceMode: boolean;
  defaultTheme: 'dark' | 'light' | 'system';
  featureFlags: {
    ratingsEnabled: boolean;
    contactFormEnabled: boolean;
    guidesEnabled: boolean;
    pwaEnabled: boolean;
  };
}

export const SettingsPage: React.FC = () => {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<Array<{ id: string; actor: string; createdAt: string; action?: string }>>([]);
  const [restoring, setRestoring] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [confirmSensitive, setConfirmSensitive] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest<{ settings: SiteSettings; updatedAt: string | null; revisions?: Array<{ id: string; actor: string; createdAt: string; action?: string }> }>('/api/admin/settings');
        setSettings(res.settings);
        setUpdatedAt(res.updatedAt);
        setRevisions(res.revisions || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load settings.');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadAttempt]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    if (settings.maintenanceMode && !confirmSensitive) {
      setError('Confirm maintenance mode change before saving.');
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{ updatedAt: string; revisions?: Array<{ id: string; actor: string; createdAt: string; action?: string }>; githubCommit?: { commitSha: string; branch: string } }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      setUpdatedAt(res.updatedAt);
      setRevisions(res.revisions || revisions);
      setFeedback(res.githubCommit ? `Published to public source (${res.githubCommit.commitSha.slice(0, 7)}). Vercel is rebuilding; a restore point was saved.` : 'Settings saved with a restore point.');
      setConfirmSensitive(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const restoreRevision = async (revisionId: string) => {
    if (!window.confirm('Restore the configuration from before this saved revision? The current settings will be preserved in history.')) return;
    setRestoring(true); setError(null); setFeedback(null);
    try {
      const res = await apiRequest<{ settings: SiteSettings; updatedAt: string; revisions?: Array<{ id: string; actor: string; createdAt: string; action?: string }> }>(`/api/admin/settings/rollback/${encodeURIComponent(revisionId)}`, { method: 'POST' });
      setSettings(res.settings); setUpdatedAt(res.updatedAt); setRevisions(res.revisions || []);
      setFeedback('Previous configuration restored and saved to history.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore settings.'); }
    finally { setRestoring(false); }
  };

  if (loading && !settings) {
    return <div className="mx-auto max-w-xl py-16 text-center">
      <RefreshCw className="mx-auto h-6 w-6 animate-spin text-indigo-500" />
      <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">Loading website configuration</p>
      <p className="mt-1 text-xs text-slate-500">Connecting to the admin API and settings database…</p>
      <p className="mt-2 text-[11px] text-slate-400">This request will time out with a useful error instead of spinning forever.</p>
    </div>;
  }
  if (!settings) {
    return <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-900 dark:bg-red-950/20">
      <AlertTriangle className="mx-auto h-7 w-7 text-red-500" />
      <h1 className="mt-3 text-lg font-semibold text-red-800 dark:text-red-200">Settings could not be loaded</h1>
      <p role="alert" className="mt-2 break-words text-sm text-red-700 dark:text-red-300">{error || 'The server did not return a configuration.'}</p>
      <button type="button" onClick={() => { setError(null); setLoading(true); setLoadAttempt(v => v + 1); }}
        className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-500">
        <RefreshCw className="h-4 w-4" /> Retry loading
      </button>
    </div>;
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Website Settings</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Persistent global preferences and feature controls. Last updated:{' '}
          <span className="font-mono">{updatedAt ? new Date(updatedAt).toLocaleString() : 'Never'}</span>
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> {feedback}
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-6 space-y-5 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium mb-1">Website Name</label>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Contact Email</label>
            <input
              type="email"
              value={settings.contactEmail}
              onChange={(e) => setSettings({ ...settings, contactEmail: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
          </div>
        </div>

        <div>
          <label className="block font-medium mb-1">Meta Description</label>
          <textarea
            rows={2}
            value={settings.siteDescription}
            onChange={(e) => setSettings({ ...settings, siteDescription: e.target.value })}
            className="w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium mb-1">Public URL</label>
            <input
              type="url"
              value={settings.publicUrl}
              onChange={(e) => setSettings({ ...settings, publicUrl: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] font-mono"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Default Theme</label>
            <select
              value={settings.defaultTheme}
              onChange={(e) => setSettings({ ...settings, defaultTheme: e.target.value as SiteSettings['defaultTheme'] })}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">System</option>
            </select>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="font-semibold">Announcement Banner</div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.announcementBanner.enabled}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  announcementBanner: { ...settings.announcementBanner, enabled: e.target.checked },
                })
              }
            />
            <span>Enable announcement banner on public website</span>
          </label>
          <input
            type="text"
            placeholder="Banner text"
            value={settings.announcementBanner.text}
            onChange={(e) =>
              setSettings({
                ...settings,
                announcementBanner: { ...settings.announcementBanner, text: e.target.value },
              })
            }
            className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
          />
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <div className="font-semibold">Homepage Content Visibility</div>
            <p className="mt-1 text-[11px] text-slate-500">Choose whether the public homepage displays the CMS updates feed. It is hidden by default; published content remains available on the Changelog page.</p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.homepageContentFeedEnabled === true}
              onChange={(e) => setSettings({ ...settings, homepageContentFeedEnabled: e.target.checked })}
            />
            <span>Show Latest from NOVA on the homepage</span>
          </label>
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(['ratingsEnabled', 'contactFormEnabled', 'guidesEnabled', 'pwaEnabled'] as const).map((flag) => (
            <label key={flag} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.featureFlags[flag]}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    featureFlags: { ...settings.featureFlags, [flag]: e.target.checked },
                  })
                }
              />
              <span>{flag.replace('Enabled', '')}</span>
            </label>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <label className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={settings.maintenanceMode}
              onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })}
            />
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Enable Maintenance Mode</span>
          </label>
          {settings.maintenanceMode && (
            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer pl-5">
              <input
                type="checkbox"
                checked={confirmSensitive}
                onChange={(e) => setConfirmSensitive(e.target.checked)}
              />
              <span>I confirm enabling maintenance mode across public routes</span>
            </label>
          )}
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D1322]">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-sm font-semibold">Configuration history</h2><p className="mt-1 text-xs text-slate-500">Every save creates a restore point. Restoring preserves the current version.</p></div>
          <span className="text-xs tabular-nums text-slate-500">{revisions.length} versions</span>
        </div>
        {revisions.length === 0 ? <p className="mt-4 text-xs text-slate-500">No saved revisions yet.</p> : <div className="mt-4 space-y-2">
          {[...revisions].reverse().slice(0, 12).map((revision) => <div key={revision.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div><div className="text-xs font-medium">{revision.action === 'rollback' ? 'Rollback event' : 'Saved configuration'}</div><div className="mt-1 text-[11px] text-slate-500">{new Date(revision.createdAt).toLocaleString()} · {revision.actor}</div></div>
            <button type="button" disabled={restoring} onClick={() => void restoreRevision(revision.id)} className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-800 dark:text-amber-300">Restore previous</button>
          </div>)}
        </div>}
      </section>
    </div>
  );
};
