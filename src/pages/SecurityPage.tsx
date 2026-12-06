import React, { useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { AuditLogEntry } from '../types/admin';

interface SecurityResponse {
  ownerEmail: string;
  authMode: string;
  supabaseConfigured: boolean;
  rlsMigrationReady: boolean;
  migrationFile: string;
  protections: Array<{ name: string; status: string; detail: string }>;
}

export const SecurityPage: React.FC = () => {
  const [security, setSecurity] = useState<SecurityResponse | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [resultFilter, setResultFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter.trim()) params.set('action', actionFilter.trim());
      if (resultFilter) params.set('result', resultFilter);
      const [sec, aud] = await Promise.all([
        apiRequest<SecurityResponse>('/api/admin/security'),
        apiRequest<{ logs: AuditLogEntry[] }>(`/api/admin/audit?${params.toString()}`),
      ]);
      setSecurity(sec);
      setLogs(aud.logs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [resultFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Security & Audit Logs</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Owner allowlist enforcement, credential boundary checks, and durable administrative audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] text-xs inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {security && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] p-5">
          <div className="text-sm font-semibold mb-4">Active Security Controls</div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {security.protections.map((p) => (
              <div key={p.name} className="rounded-lg border border-slate-200 dark:border-slate-800/80 p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                    {p.name}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-500">{p.status}</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400">{p.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">Audit History ({logs.length})</div>
          <div className="flex items-center gap-2 text-xs">
            <input
              type="search"
              placeholder="Filter action (e.g. auth, tool)..."
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            />
            <select
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14]"
            >
              <option value="">All Results</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-3 px-4 font-medium">Timestamp</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Target</th>
                <th className="py-3 px-4 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {logs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 font-mono">{log.actor_id}</td>
                  <td className="py-2.5 px-4 font-mono font-semibold">{log.action}</td>
                  <td className="py-2.5 px-4 font-mono text-slate-500">
                    {log.target_type} · {log.target_id}
                  </td>
                  <td className="py-2.5 px-4 font-mono">
                    <span
                      className={
                        log.result === 'success'
                          ? 'text-emerald-500'
                          : log.result === 'denied'
                            ? 'text-amber-500'
                            : 'text-red-500'
                      }
                    >
                      {log.result}
                    </span>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    No audit records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
