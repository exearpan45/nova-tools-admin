import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, BarChart3, CheckCircle2, Clock3, Mail, RefreshCw, Save, Search, Send, ShieldCheck, Smartphone } from 'lucide-react';
import { apiRequest } from '../api/client';

interface ReportSettings {
  enabled: boolean;
  recipient: string;
  includeAnalytics: boolean;
  includeSearch: boolean;
  includeErrors: boolean;
  includeUptime: boolean;
  includeDeployments: boolean;
  lastSentAt: string | null;
  lastSentStatus: 'sent' | 'failed' | null;
  lastSentError: string | null;
}
interface DeliveryStatus {
  emailConfigured: boolean;
  cronConfigured: boolean;
  whatsappConfigured: boolean;
  schedule: string;
}
const panel = 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-[#0D1322]';

export const DailyReportPage: React.FC = () => {
  const [settings, setSettings] = useState<ReportSettings | null>(null);
  const [delivery, setDelivery] = useState<DeliveryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<{ settings: ReportSettings; delivery: DeliveryStatus }>('/api/admin/daily-report');
      setSettings(result.settings);
      setDelivery(result.delivery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load daily report settings.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true); setError(null); setFeedback(null);
    try {
      const result = await apiRequest<{ settings: ReportSettings }>('/api/admin/daily-report', {
        method: 'PUT', body: JSON.stringify({ settings }),
      });
      setSettings(result.settings);
      setFeedback('Daily report preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save report settings.');
    } finally { setSaving(false); }
  };

  const sendNow = async () => {
    setSending(true); setError(null); setFeedback(null);
    try {
      const result = await apiRequest<{ ok: boolean; message: string; sentAt?: string }>('/api/admin/daily-report/send', { method: 'POST' });
      setFeedback(result.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report email could not be sent.');
    } finally { setSending(false); }
  };

  if (loading && !settings) return <div className="py-16 text-center text-xs text-slate-500"><RefreshCw className="mx-auto mb-3 h-5 w-5 animate-spin" />Loading report configuration…</div>;
  if (!settings) return <section className={panel}><p className="text-sm font-semibold">Daily report settings unavailable</p><p className="mt-2 text-xs text-slate-500">{error || 'The report service did not return a configuration.'}</p><button type="button" onClick={() => void load()} className="mt-4 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white">Retry</button></section>;

  const toggle = (key: keyof Pick<ReportSettings, 'includeAnalytics' | 'includeSearch' | 'includeErrors' | 'includeUptime' | 'includeDeployments'>, label: string, detail: string, Icon: React.FC<{ className?: string }>) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <input type="checkbox" checked={settings[key]} onChange={(event) => setSettings({ ...settings, [key]: event.target.checked })} className="mt-1 h-4 w-4 accent-indigo-600" />
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
      <span className="min-w-0"><span className="block text-xs font-semibold">{label}</span><span className="mt-1 block text-[11px] leading-relaxed text-slate-500">{detail}</span></span>
    </label>
  );

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><div className="flex items-center gap-2"><h1 className="text-xl font-semibold tracking-tight">Daily Website Intelligence</h1><span className="rounded-full bg-indigo-500/10 px-2 py-1 text-[10px] font-semibold text-indigo-500">REPORT CENTER</span></div><p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">A daily operating brief for NOVA Tools: traffic, Google visibility, technical issues, crashes, uptime and deployments.</p></div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:hover:bg-slate-800"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh status</button>
      </header>

      {error && <div role="alert" className="rounded-xl border border-rose-500/25 bg-rose-500/[.06] p-3 text-xs text-rose-600 dark:text-rose-300">{error}</div>}
      {feedback && <div role="status" className="rounded-xl border border-emerald-500/25 bg-emerald-500/[.06] p-3 text-xs text-emerald-600 dark:text-emerald-300">{feedback}</div>}

      <section className={panel}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3"><div className="rounded-xl bg-indigo-500/10 p-2.5 text-indigo-500"><Mail className="h-5 w-5" /></div><div><h2 className="text-sm font-semibold">Daily email delivery</h2><p className="mt-1 text-xs text-slate-500">{delivery?.schedule || 'Daily schedule'} · India Standard Time</p><p className="mt-1 text-[11px] text-slate-500">Email is sent through the existing Resend integration.</p></div></div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} className="h-4 w-4 accent-indigo-600" /> Enable daily report</label>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div><label className="mb-1 block text-[11px] font-semibold text-slate-500">Report recipient</label><input type="email" value={settings.recipient} onChange={(event) => setSettings({ ...settings, recipient: event.target.value })} className="h-10 w-full rounded-lg border border-slate-200 bg-transparent px-3 text-sm outline-none focus:border-indigo-500 dark:border-slate-700" placeholder="you@example.com" /></div>
          <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800"><div className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-indigo-500" /> Delivery readiness</div><div className="mt-2 flex items-center justify-between"><span className="text-slate-500">Resend sender/API</span><span className={delivery?.emailConfigured ? 'text-emerald-500' : 'text-amber-500'}>{delivery?.emailConfigured ? 'Configured' : 'Needs setup'}</span></div><div className="mt-1 flex items-center justify-between"><span className="text-slate-500">Daily scheduler secret</span><span className={delivery?.cronConfigured ? 'text-emerald-500' : 'text-amber-500'}>{delivery?.cronConfigured ? 'Configured' : 'Needs setup'}</span></div></div>
        </div>
      </section>

      <section className={panel}>
        <div><h2 className="text-sm font-semibold">Report contents</h2><p className="mt-1 text-xs text-slate-500">Choose which sections are included in every daily email.</p></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {toggle('includeAnalytics', 'Google Analytics', 'Users, sessions, page views, engagement, top pages and acquisition channels.', BarChart3)}
          {toggle('includeSearch', 'SEO & Search Console', 'Clicks, impressions, CTR, average position, top queries and latest SEO scan.', Search)}
          {toggle('includeErrors', 'Crashes, bugs & errors', 'Recent admin error-feed events, severity, affected details and timestamps.', AlertTriangle)}
          {toggle('includeUptime', 'Website availability', 'Homepage, robots.txt and sitemap HTTP status and response time.', Activity)}
          {toggle('includeDeployments', 'Deployments', 'Latest production/preview deployment status when Vercel API access is configured.', Clock3)}
        </div>
      </section>

      <section className={panel}>
        <div className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-slate-500" /><h2 className="text-sm font-semibold">WhatsApp delivery</h2><span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-500">{delivery?.whatsappConfigured ? 'CREDENTIALS PRESENT' : 'NOT CONFIGURED'}</span></div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">WhatsApp is not activated yet. It requires a Meta WhatsApp Business Cloud API sender, server-side access token, phone-number ID, your verified recipient number, and an approved message template for scheduled business-initiated reports. No WhatsApp messages will be sent until those are configured and verified.</p>
      </section>

      <section className={panel}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-sm font-semibold">Delivery history</h2><p className="mt-1 text-xs text-slate-500">{settings.lastSentAt ? 'Last attempt: ' + new Date(settings.lastSentAt).toLocaleString() : 'No successful report has been recorded yet.'}</p>{settings.lastSentStatus === 'failed' && settings.lastSentError && <p className="mt-1 text-xs text-rose-500">{settings.lastSentError}</p>}</div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void save()} disabled={saving} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold disabled:opacity-50 dark:border-slate-700"><Save className="h-3.5 w-3.5" />{saving ? 'Saving…' : 'Save settings'}</button><button type="button" onClick={() => void sendNow()} disabled={sending || !delivery?.emailConfigured} className="inline-flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Send className={`h-3.5 w-3.5 ${sending ? 'animate-pulse' : ''}`} />{sending ? 'Sending…' : 'Send report now'}</button></div>
        </div>
      </section>
      <p className="text-[11px] leading-relaxed text-slate-500">Google Analytics and Search Console can have reporting delays. The email labels unavailable sources explicitly and never substitutes missing data with zero. Error reports include only the admin's recorded warning/error feed, not a complete browser-session replay.</p>
    </div>
  );
};
