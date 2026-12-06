import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, AlertCircle, Sun, Moon } from 'lucide-react';
import { apiRequest, setSessionToken } from '../api/client';
import type { AuthStatusResponse, OwnerProfile } from '../types/admin';

interface AuthGateProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (owner: OwnerProfile) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ theme, onToggleTheme, onAuthenticated }) => {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [email, setEmail] = useState('exe.arpan45@gmail.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    setLoadingStatus(true);
    setError(null);
    try {
      const data = await apiRequest<AuthStatusResponse>('/api/auth/status');
      setStatus(data);
      if (data.ownerEmailHint) setEmail(data.ownerEmailHint);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check authentication status.');
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (status?.setupRequired && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = status?.setupRequired ? '/api/auth/claim' : '/api/auth/login';
      const resp = await apiRequest<{ token: string; owner: OwnerProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSessionToken(resp.token);
      onAuthenticated(resp.owner);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-50 dark:bg-[#070B14] text-slate-900 dark:text-slate-100 p-6">
      <div className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center font-bold text-sm">
            NC
          </div>
          <span className="text-base font-semibold tracking-tight whitespace-nowrap">
            NOVA Control Center
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle color theme"
          className="h-10 w-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1322] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-auto py-10">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0D1322] p-7">
          <div className="flex items-center gap-2.5 text-indigo-600 dark:text-indigo-400 text-xs font-medium mb-3">
            {status?.setupRequired ? <ShieldCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            <span>
              {loadingStatus
                ? 'Checking authentication provider'
                : status?.supabaseConfigured
                  ? 'Supabase Owner Authentication'
                  : status?.envPasscodeConfigured
                    ? 'Server Passcode Verification'
                    : status?.setupRequired
                      ? 'First-Run Owner Claim'
                      : 'Owner Credential Verification'}
            </span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white mb-2">
            {status?.setupRequired ? 'Claim Owner Access' : 'Sign in to NOVA Control Center'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
            {status?.setupRequired
              ? 'Supabase credentials are not configured in this environment yet. Set an initial owner password for exe.arpan45@gmail.com to unlock the control panel.'
              : 'Administrative access is restricted to the verified NOVA Tools owner account.'}
          </p>

          {error && (
            <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="owner-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Owner Email
              </label>
              <input
                id="owner-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className="w-full h-11 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="owner-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {status?.setupRequired ? 'Create Owner Password (min 10 chars)' : 'Password'}
              </label>
              <input
                id="owner-password"
                type="password"
                required
                minLength={status?.setupRequired ? 10 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={status?.setupRequired ? 'new-password' : 'current-password'}
                className="w-full h-11 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {status?.setupRequired && (
              <div>
                <label htmlFor="owner-password-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="owner-password-confirm"
                  type="password"
                  required
                  minLength={10}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full h-11 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070B14] px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || loadingStatus}
              className="w-full h-11 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {submitting
                ? 'Verifying...'
                : status?.setupRequired
                  ? 'Claim Owner Access'
                  : 'Sign In'}
            </button>
          </form>

          {!loadingStatus && status && !status.supabaseConfigured && (
            <p className="mt-5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Production tip: Configure <code className="font-mono">SUPABASE_URL</code> and{' '}
              <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in server environment variables to switch directly to NOVA Tools Supabase Auth.
            </p>
          )}
        </div>
      </div>

      <footer className="max-w-5xl w-full mx-auto text-xs text-slate-500 dark:text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>NOVA Control Center · Independent Admin Platform</span>
        <span>Owner: Arpan Goswami</span>
      </footer>
    </div>
  );
};
