import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle, ExternalLink } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { EnvVarDescriptor, IntegrationState } from '../types/admin';

export const IntegrationsPage: React.FC = () => {
  const [integrations, setIntegrations] = useState<IntegrationState[]>([]);
  const [envManifest, setEnvManifest] = useState<EnvVarDescriptor[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [googleOAuth, setGoogleOAuth] = useState<{ configured: boolean; connected: boolean; connectedAt: string | null; error: string | null }>({ configured: false, connected: false, connectedAt: null, error: null });
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [oauthNotice] = useState(() => new URLSearchParams(window.location.search).get('google_oauth'));

  const load = async (recheck = false) => {
    if (recheck) setChecking(true);
    else setLoading(true);
    try {
      const res = await apiRequest<{ integrations: IntegrationState[]; envManifest?: EnvVarDescriptor[] }>(
        recheck ? '/api/admin/integrations/check' : '/api/admin/integrations',
        recheck ? { method: 'POST' } : undefined
      );
      setIntegrations(res.integrations);
      if (res.envManifest) {
        setEnvManifest(res.envManifest);
      }
      try {
        const status = await apiRequest<{ configured: boolean; connected: boolean; connectedAt: string | null; error: string | null }>('/api/google/oauth/status');
        setGoogleOAuth(status);
      } catch (error) {
        setGoogleOAuth((current) => ({ ...current, error: error instanceof Error ? error.message : 'Unable to check Google OAuth status.' }));
      }
    } finally {
      setLoading(false);
      setChecking(false);
    }
  };

  useEffect(() => {
    load(false);
  }, []);

  const connectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      const result = await apiRequest<{ authorizationUrl: string }>('/api/google/oauth/start', { method: 'POST' });
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      setGoogleOAuth((current) => ({ ...current, error: error instanceof Error ? error.message : 'Unable to start Google authorization.' }));
      setConnectingGoogle(false);
    }
  };

  const badgeLabel = (intg: IntegrationState) => {
    if (intg.provider === 'ga4' && intg.status === 'not_configured') {
      return { text: 'NOVA Admin reporting not active', icon: AlertTriangle, cls: 'text-amber-500' };
    }
    if (intg.provider === 'gsc' && intg.status === 'not_configured') {
      return { text: 'OpenSEO connected · Direct API disabled', icon: AlertTriangle, cls: 'text-amber-500' };
    }
    if (intg.provider === 'resend' && intg.status === 'partially_connected' && /onboarding@resend\.dev|verified sending domain/i.test(intg.lastError || '')) {
      return { text: 'API connected · test sender', icon: AlertTriangle, cls: 'text-amber-500' };
    }
    switch (intg.status) {
      case 'connected':
        return { text: 'Connected', icon: CheckCircle2, cls: 'text-emerald-500' };
      case 'partially_connected':
        return { text: 'Partially connected', icon: AlertTriangle, cls: 'text-amber-500' };
      case 'not_configured':
        return { text: 'Not configured', icon: XCircle, cls: 'text-slate-400' };
      case 'permission_denied':
        return { text: 'Permission denied', icon: XCircle, cls: 'text-red-500' };
      default:
        return { text: 'Temporarily unavailable', icon: AlertTriangle, cls: 'text-amber-500' };
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Integration Center</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live verification of Supabase, GitHub, Vercel, Google Analytics 4, Search Console, and Resend. Optional integrations never block startup.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={checking}
          className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} /> Run Live Health Check
        </button>
      </div>

      {oauthNotice && (
        <div className={`rounded-lg border p-3 text-xs ${oauthNotice === 'connected' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-300'}`}>
          {oauthNotice === 'connected' ? 'Google authorization completed. Run Live Health Check to verify Analytics and Search Console access.' : 'Google authorization did not complete. Check the OAuth configuration and try again.'}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1322]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">NOVA Admin · Google account authorization</h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {googleOAuth.connected
                ? `Google account authorized${googleOAuth.connectedAt ? ' · ' + new Date(googleOAuth.connectedAt).toLocaleString() : ''}. Refresh tokens are encrypted in Supabase.`
                : googleOAuth.configured
                  ? 'OAuth is configured. Authorize the Google account with access to the NOVA TOOLS 2 GA4 property and the NOVA Search Console property.'
                  : 'OAuth setup is incomplete. Check the Google OAuth client, encryption key, and Supabase server connection.'}
            </p>
            {googleOAuth.error && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{googleOAuth.error}</p>}
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">One consent flow requests read-only access to both Google Analytics and Search Console. Reconnecting replaces the stored authorization only after Google returns a new refresh token.</p>
          </div>
          <button type="button" onClick={connectGoogle} disabled={!googleOAuth.configured || connectingGoogle}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50">
            <ExternalLink className="h-3.5 w-3.5" /> {connectingGoogle ? 'Connecting…' : googleOAuth.connected ? 'Reconnect Google' : 'Connect Google Analytics'}
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-indigo-200/70 bg-indigo-50/60 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/15">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Separate service · OpenSEO</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              OpenSEO has its own Google connection and selected GA4 property (NOVA TOOLS 2 · 567373729). This is separate from NOVA Admin authorization and is shown for reference only.
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-indigo-200 px-2.5 py-1 text-[10px] font-medium text-indigo-700 dark:border-indigo-800 dark:text-indigo-300">External connection</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href="https://app.openseo.so/p/c19f8987-210d-49ab-84a7-cfc395468463/search-performance" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-white px-3 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-[#0D1322] dark:text-indigo-300 dark:hover:bg-indigo-950/40">Open Search Console</a>
          <a href="https://app.openseo.so/p/c19f8987-210d-49ab-84a7-cfc395468463/settings/integrations" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-500">Manage Google Analytics</a>
        </div>
      </section>

      {loading ? (
        <div className="py-12 text-center text-xs text-slate-500">Checking integrations...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {integrations.map((intg) => {
              const st = badgeLabel(intg);
              const Icon = st.icon;
              const isCalmOptional = Boolean(intg.optional && intg.status === 'not_configured');
              return (
                <div
                  key={intg.provider}
                  className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-5 space-y-4 text-xs"
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800/80">
                    <div>
                      <div className="text-sm font-semibold">
                        {intg.label}
                        {intg.optional && (
                          <span className="ml-1.5 text-xs font-normal text-slate-400">· Optional</span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                        Checked {new Date(intg.lastCheckedAt).toLocaleTimeString()}
                        {intg.lastSuccessAt && ` · Last OK ${new Date(intg.lastSuccessAt).toLocaleTimeString()}`}
                      </div>
                    </div>
                    <span className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${st.cls}`}>
                      <Icon className="h-4 w-4" />
                      {st.text}
                    </span>
                  </div>

                  {(intg.lastError || (intg.optional && intg.status === 'not_configured' && (intg.provider === 'ga4' || intg.provider === 'gsc'))) && (
                    <div
                      className={
                        isCalmOptional
                          ? 'rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#070B14] p-3 text-slate-600 dark:text-slate-300'
                          : 'rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-amber-800 dark:text-amber-200'
                      }
                    >
                      {intg.provider === 'ga4' && intg.status === 'not_configured'
                        ? 'NOVA Admin requires the GA4 property ID and a valid Google account or service-account authorization. The external OpenSEO connection does not activate this API.'
                        : intg.provider === 'gsc' && intg.status === 'not_configured'
                          ? 'Reconnect the Google account and approve Search Console read-only access; verify it can access the configured property.'
                          : intg.lastError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Available Operations</div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                        {intg.availableOperations.length ? (
                          intg.availableOperations.map((op) => <li key={op}>· {op}</li>)
                        ) : (
                          <li>· None currently active</li>
                        )}
                      </ul>
                    </div>
                    <div>
                      <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Missing Permissions / Vars</div>
                      <ul className="space-y-1 text-slate-600 dark:text-slate-400 font-mono text-[11px]">
                        {intg.missingPermissions.length ? (
                          intg.missingPermissions.map((mp) => <li key={mp}>· {mp}</li>)
                        ) : (
                          <li className="font-sans text-emerald-500">All required permissions present</li>
                        )}
                      </ul>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Setup Notes</div>
                    <ul className="space-y-1 text-slate-500 dark:text-slate-400">
                      {intg.setupInstructions.map((s) => (
                        <li key={s}>· {s}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          {envManifest.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Environment Variable Status</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Server-evaluated configuration presence (values are never sent to the browser).
                  </p>
                </div>
                <div className="text-xs font-mono text-slate-500 tabular-nums">
                  {envManifest.filter((v) => v.configured).length} / {envManifest.length} set
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2.5 px-4 font-medium">Variable</th>
                      <th className="py-2.5 px-4 font-medium">Requirement</th>
                      <th className="py-2.5 px-4 font-medium">Scope</th>
                      <th className="py-2.5 px-4 font-medium">Capability</th>
                      <th className="py-2.5 px-4 font-medium text-right">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {envManifest.map((item) => (
                      <tr key={item.name}>
                        <td className="py-2.5 px-4 font-mono font-medium">{item.name}</td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">
                          {item.requiredAtStartup ? 'Required at startup' : 'Optional'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-500">{item.scope}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{item.feature}</td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          {item.configured ? (
                            <span className="text-emerald-500">configured</span>
                          ) : (
                            <span className="text-slate-400">not configured</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
