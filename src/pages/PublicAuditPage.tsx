import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { PublicAuditFinding } from '../types/admin';

interface AuditResponse {
  auditedAt: string;
  publicUrl: string;
  httpStatus: number | null;
  findings: PublicAuditFinding[];
  summary: { critical: number; warning: number; info: number; pass: number };
}

export const PublicAuditPage: React.FC = () => {
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AuditResponse>('/api/admin/audit-public');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Public audit failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAudit();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">NOVA Tools Public Website Audit</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Live inspection of <span className="font-mono">https://nova-tools-dun.vercel.app</span> and{' '}
            <span className="font-mono">exearpan45/Nova-Tools</span> without modifying production.
          </p>
        </div>
        <button
          type="button"
          onClick={runAudit}
          disabled={loading}
          className="h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Re-run Live Audit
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
              <div className="text-xs text-slate-500">Passed Checks</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-emerald-500">{data.summary.pass}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Warnings / Bugs Found</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-amber-500">{data.summary.warning}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Critical Failures</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-red-500">{data.summary.critical}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-4">
              <div className="text-xs text-slate-500">Informational Notes</div>
              <div className="mt-2 text-2xl font-semibold font-mono tabular-nums">{data.summary.info}</div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] divide-y divide-slate-100 dark:divide-slate-800/70">
            {data.findings.map((f) => (
              <div key={f.id} className="p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {f.severity === 'pass' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : f.severity === 'warning' ? (
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                    ) : f.severity === 'critical' ? (
                      <XCircle className="h-4 w-4 text-red-500 shrink-0" />
                    ) : (
                      <Info className="h-4 w-4 text-indigo-500 shrink-0" />
                    )}
                    <span>{f.title}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-500">
                    {f.area} · {f.fileOrUrl}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{f.detail}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold">Recommendation:</span> {f.recommendation}
                </p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
