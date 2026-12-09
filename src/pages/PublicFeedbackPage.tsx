import React, { useState } from 'react';
import { Star, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../api/client';

export const PublicFeedbackPage: React.FC = () => {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token || rating < 1) { setError('Choose a rating to continue.'); return; }
    setBusy(true); setError('');
    try {
      await apiRequest('/api/support/feedback', { method: 'POST', body: JSON.stringify({ token, rating, feedback }) });
      setDone(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to submit feedback.'); }
    finally { setBusy(false); }
  };

  return <main className="min-h-dvh bg-slate-950 px-4 py-12 text-slate-100">
    <div className="mx-auto max-w-lg rounded-3xl border border-slate-800 bg-[#0D1322] p-6 shadow-2xl sm:p-9">
      <div className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-400">NOVA Tools Support</div>
      {done ? <div className="py-10 text-center"><CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" /><h1 className="mt-4 text-2xl font-semibold">Thank you!</h1><p className="mt-2 text-sm text-slate-400">Your feedback has been recorded. It helps us make NOVA better.</p></div> : <>
        <h1 className="mt-4 text-2xl font-semibold">How was your support experience?</h1>
        <p className="mt-2 text-sm text-slate-400">Your feedback is linked to a support ticket and can only be submitted once.</p>
        {!token && <p className="mt-5 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-300">This feedback link is missing its access token.</p>}
        <form onSubmit={submit} className="mt-7 space-y-5">
          <fieldset><legend className="mb-3 text-sm font-semibold">Your rating</legend><div className="flex gap-2">{[1,2,3,4,5].map((n) => <button key={n} type="button" onClick={() => setRating(n)} aria-label={n + ' stars'} aria-pressed={rating === n} className="rounded-xl p-2 transition hover:bg-slate-800"><Star className={'h-8 w-8 ' + (rating >= n ? 'fill-amber-400 text-amber-400' : 'text-slate-600')} /></button>)}</div><p className="mt-2 text-xs text-slate-500">{rating ? rating + ' out of 5' : 'Select 1 to 5 stars'}</p></fieldset>
          <label className="block space-y-2"><span className="text-sm font-semibold">Anything else? <span className="font-normal text-slate-500">(optional)</span></span><textarea rows={4} maxLength={1000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Tell us what went well or what we could improve…" className="w-full rounded-xl border border-slate-700 bg-[#070B14] p-3 text-sm outline-none focus:border-indigo-500" /></label>
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <button type="submit" disabled={busy || !token || rating < 1} className="h-11 w-full rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? 'Submitting…' : 'Submit feedback'}</button>
        </form>
      </>}
    </div>
  </main>;
};
