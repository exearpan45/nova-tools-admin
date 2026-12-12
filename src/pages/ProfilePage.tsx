import React, { useEffect, useState } from 'react';
import { Save, UserRound, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api/client';

interface OwnerProfileData {
  displayName: string;
  avatarUrl: string;
  email: string;
}

export const ProfilePage: React.FC = () => {
  const [profile, setProfile] = useState<OwnerProfileData>({ displayName: '', avatarUrl: '', email: '' });
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ profile: OwnerProfileData; updatedAt: string | null }>('/api/admin/profile')
      .then((result) => {
        if (!active) return;
        setProfile(result.profile);
        setUpdatedAt(result.updatedAt);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load profile.'))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const result = await apiRequest<{ profile: OwnerProfileData; updatedAt: string }>('/api/admin/profile', {
        method: 'PUT',
        body: JSON.stringify({ displayName: profile.displayName, avatarUrl: profile.avatarUrl }),
      });
      setProfile(result.profile);
      setUpdatedAt(result.updatedAt);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="py-12 text-center text-xs text-slate-500">Loading owner profile...</div>;

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">My Profile</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Manage your private admin identity and display preferences.</p>
      </div>
      {error && <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">{error}</div>}
      {saved && <div role="status" className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">Profile saved successfully.</div>}
      <form onSubmit={save} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-6 space-y-5">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070B14] overflow-hidden flex items-center justify-center">
            {profile.avatarUrl ? <img src={profile.avatarUrl} alt="Profile avatar preview" className="h-full w-full object-cover" referrerPolicy="no-referrer" /> : <UserRound className="h-7 w-7 text-slate-400" />}
          </div>
          <div><div className="text-sm font-semibold">{profile.displayName || 'Your admin profile'}</div><div className="text-xs text-slate-500">{profile.email}</div></div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="profile-name" className="block text-xs font-medium">Display name</label>
          <input id="profile-name" required maxLength={80} value={profile.displayName} onChange={(e) => setProfile({ ...profile, displayName: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-sm" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="profile-avatar" className="block text-xs font-medium">Avatar image URL <span className="text-slate-400">(optional HTTPS)</span></label>
          <input id="profile-avatar" type="url" placeholder="https://example.com/avatar.png" value={profile.avatarUrl} onChange={(e) => setProfile({ ...profile, avatarUrl: e.target.value })} className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] text-sm" />
          <p className="text-[11px] text-slate-500">Use an image URL you control. The email address remains tied to your authenticated account and cannot be changed here.</p>
        </div>
        <div className="rounded-xl bg-slate-50 dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 p-3 flex gap-2 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />
          Your profile is private to the authenticated admin account. Changes are recorded in the security audit history.
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500">{updatedAt ? `Last saved ${new Date(updatedAt).toLocaleString()}` : 'Not saved yet'}</span>
          <button type="submit" disabled={saving || !profile.displayName.trim()} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-2"><Save className="h-3.5 w-3.5" />{saving ? 'Saving...' : 'Save profile'}</button>
        </div>
      </form>
    </div>
  );
};
