import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { EnvVarDescriptor, IntegrationState } from '../types/admin';

export const IntegrationsPage: React.FC = () => {
  const [integrations, setIntegrations] = useState<IntegrationState[]>([]);
  const [envManifest, setEnvManifest] = useState<EnvVarDescriptor[]>([]);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);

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
    } finally {
      setLoading(false);
      setChecking(false);
    }
  };

  useEffect(() => {
    load(false);
  }, []);

  const badgeLabel = (intg: IntegrationState) => {
    if (intg.provider === 'ga4' && intg.status === 'not_configured') {
      return { text: 'OpenSEO connected · Direct API disabled', icon: AlertTriangle, cls: 'text-amber-500' };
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

      <section className="rounded-xl border border-indigo-200/70 bg-indigo-50/60 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/15">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">External Google connection · OpenSEO</h2>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Search Console and Google Analytics are connected in OpenSEO. Selected GA4 property: NOVA TOOLS 2 (567373729). This confirms OpenSEO access only; it does not activate NOVA Admin's separate server-side reporting APIs. Each Google card below shows that distinction and the exact missing setup.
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

                  {(intg.lastError || intg.provider === 'ga4' || intg.provider === 'gsc') && (
                    <div
                      className={
                        isCalmOptional
                          ? 'rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#070B14] p-3 text-slate-600 dark:text-slate-300'
                          : 'rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-amber-800 dark:text-amber-200'
                      }
                    >
                      {intg.provider === 'ga4' && intg.status === 'not_configured'
                        ? 'OpenSEO has the selected GA4 property (NOVA TOOLS 2 · 567373729). NOVA Admin reporting is not active because GA4_PROPERTY_ID and a valid GOOGLE_SERVICE_ACCOUNT_JSON are not configured on this server.'
                        : intg.provider === 'gsc' && intg.status === 'not_configured'
                          ? 'Search Console is connected in OpenSEO. NOVA Admin cannot import Search Console reports until a valid GOOGLE_SERVICE_ACCOUNT_JSON is configured and granted access to the property.'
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
