import React from 'react';
import {
  Activity, ArrowUpRight, BarChart3, BookOpen, Bug, FileText, Globe,
  Layers, LockKeyhole, Mail, Plug, RotateCcw, Settings, ShieldCheck,
  Star, Wrench, DatabaseBackup, History, ExternalLink,
} from 'lucide-react';
import type { AdminSection } from '../types/admin';

type Props = { onNavigate: (section: AdminSection) => void };

const groups: Array<{ title: string; description: string; items: Array<{ section: AdminSection; title: string; detail: string; icon: React.FC<{className?: string}> }> }> = [
  { title: 'Edit the public website', description: 'Manage the content and structure visitors see.', items: [
    { section: 'tools', title: 'Tool Catalog', detail: 'Edit tool metadata, visibility, availability and featured status.', icon: Wrench },
    { section: 'categories', title: 'Categories & Suites', detail: 'Manage category names, order, visibility and appearance.', icon: Layers },
    { section: 'cms', title: 'Content CMS', detail: 'Create, edit, publish, unpublish and restore content revisions.', icon: FileText },
    { section: 'settings', title: 'Website Settings', detail: 'Site identity, banner, theme, feature switches and maintenance mode.', icon: Settings },
    { section: 'seo', title: 'SEO & Search', detail: 'Review search performance and SEO configuration.', icon: Globe },
    { section: 'public-audit', title: 'Public Site Audit', detail: 'Review public-facing checks and recommendations.', icon: ShieldCheck },
  ]},
  { title: 'Operate NOVA', description: 'Handle visitors, feedback, health and day-to-day activity.', items: [
    { section: 'analytics', title: 'Analytics', detail: 'Traffic, usage and engagement reporting.', icon: BarChart3 },
    { section: 'ratings', title: 'Ratings & Feedback', detail: 'Review feedback and moderation actions.', icon: Star },
    { section: 'inbox', title: 'Contact Inbox', detail: 'Read messages, add notes and manage replies.', icon: Mail },
    { section: 'operations', title: 'Operations Centre', detail: 'Support workflow, activity, customer history and backups.', icon: Activity },
    { section: 'notifications', title: 'NOVA Pulse', detail: 'Live notifications and event history.', icon: Activity },
    { section: 'error-center', title: 'Error & Change Center', detail: 'Investigate reported errors and recorded changes.', icon: Bug },
  ]},
  { title: 'Security, credentials & platform', description: 'Manage access carefully and inspect connected services.', items: [
    { section: 'integrations', title: 'Integrations & Credentials', detail: 'Check connected services and see which server secrets are configured.', icon: Plug },
    { section: 'security', title: 'Security & Audit Logs', detail: 'Review access protections and administrative actions.', icon: LockKeyhole },
    { section: 'profile', title: 'Owner Profile', detail: 'Update the private admin display name and avatar.', icon: BookOpen },
  ]},
];

const card = 'group rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-lg hover:shadow-indigo-950/5 dark:border-slate-800 dark:bg-[#0D1322] dark:hover:border-indigo-500/60';

export const ControlRoomPage: React.FC<Props> = ({ onNavigate }) => (
  <div className="space-y-7">
    <div className="relative overflow-hidden rounded-3xl border border-indigo-500/20 bg-gradient-to-br from-indigo-600/10 via-white to-cyan-500/10 p-6 dark:from-indigo-500/15 dark:via-[#0D1322] dark:to-cyan-500/10 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/20 bg-indigo-500/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-600 dark:text-indigo-300"><Activity className="h-3.5 w-3.5" /> NOVA administration</div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Master Control Room</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">One place to reach every admin area, manage the live catalog, review credentials status, and recover from mistakes.</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-3 text-xs dark:border-slate-700 dark:bg-black/20">
          <div className="font-semibold">Safety first</div>
          <p className="mt-1 max-w-[220px] text-slate-500 dark:text-slate-400">Sensitive changes are routed through the provider's secure settings. Secret values are never displayed here.</p>
        </div>
      </div>
    </div>

    {groups.map((group) => (
      <section key={group.title} className="space-y-3">
        <div><h2 className="text-base font-semibold">{group.title}</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{group.description}</p></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {group.items.map((item) => {
            const Icon = item.icon;
            return <button key={item.section} type="button" onClick={() => onNavigate(item.section)} className={card}>
              <div className="flex items-start justify-between gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"><Icon className="h-5 w-5" /></span><ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-indigo-500" /></div>
              <div className="mt-4 text-sm font-semibold">{item.title}</div>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{item.detail}</p>
            </button>;
          })}
        </div>
      </section>
    ))}

    <section className="space-y-3">
      <div><h2 className="text-base font-semibold">Recovery & credential management</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Use the correct recovery path for each type of change. No destructive rollback is run automatically.</p></div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className={card}>
          <div className="flex items-center gap-2 text-sm font-semibold"><DatabaseBackup className="h-4 w-4 text-indigo-500" /> Admin data backup & restore</div>
          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Export an admin backup or restore/merge a previous JSON backup. Restore is a merge, not a full destructive replacement.</p>
          <button type="button" onClick={() => onNavigate('operations')} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Open Backup & Restore <ArrowUpRight className="h-3.5 w-3.5" /></button>
        </div>
        <div className={card}>
          <div className="flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4 text-indigo-500" /> Content revision rollback</div>
          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">CMS revisions can be restored from the selected content item's revision history.</p>
          <button type="button" onClick={() => onNavigate('cms')} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Open Content CMS <ArrowUpRight className="h-3.5 w-3.5" /></button>
        </div>
        <div className={card}>
          <div className="flex items-center gap-2 text-sm font-semibold"><RotateCcw className="h-4 w-4 text-indigo-500" /> Production deployment rollback</div>
          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Review previous production builds in Vercel. Promote a known-good deployment if a release causes problems.</p>
          <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Open Vercel Dashboard <ExternalLink className="h-3.5 w-3.5" /></a>
        </div>
        <div className={card}>
          <div className="flex items-center gap-2 text-sm font-semibold"><LockKeyhole className="h-4 w-4 text-indigo-500" /> Rotate credentials safely</div>
          <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Credential values are intentionally never editable or readable in this browser panel. Rotate GitHub, Supabase, Resend and other server secrets in the hosting provider, then run the integration health check.</p>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold">
            <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-300">Vercel env vars <ExternalLink className="h-3 w-3" /></a>
            <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-300">GitHub tokens <ExternalLink className="h-3 w-3" /></a>
            <a href="https://supabase.com/dashboard/project/vyisrvviecykgepnvlzn/settings/api" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-300">Supabase API settings <ExternalLink className="h-3 w-3" /></a>
            <a href="https://resend.com/api-keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-300">Resend API keys <ExternalLink className="h-3 w-3" /></a>
          </div>
          <button type="button" onClick={() => onNavigate('integrations')} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300">Verify integrations <ArrowUpRight className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div className="rounded-2xl border border-amber-300/60 bg-amber-50/70 p-4 text-xs leading-5 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-200">
        <strong>Rollback boundary:</strong> admin backup restore currently merges admin database records; it does not restore public GitHub source files or environment secrets. Use Vercel deployment history for application releases, GitHub commit history for source files, and each CMS item's revision history for content.
      </div>
    </section>
  </div>
);
