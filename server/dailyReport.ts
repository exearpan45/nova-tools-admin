import { getDb, isSupabaseServerConfigured, supabaseServiceFetch } from './db.ts';
import { queryGa4Analytics, querySearchConsole, sendResendEmail } from './integrations.ts';

export interface DailyReportSettings {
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

type ReportNotification = {
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  related_type?: string | null;
  related_id?: string | null;
  created_at: string;
};

type AuditRow = { created_at: string; safe_metadata: unknown; target_id?: string };

const SETTINGS_KEY = 'daily_report_config';
const DEFAULT_SITE_URL = 'https://nova-tools-dun.vercel.app';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseValue(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return {};
}

function normalizeSettings(value: unknown, ownerEmail: string): DailyReportSettings {
  const raw = parseValue(value);
  const recipient = typeof raw.recipient === 'string' && EMAIL_RE.test(raw.recipient.trim())
    ? raw.recipient.trim().toLowerCase() : ownerEmail;
  return {
    enabled: raw.enabled === true,
    recipient,
    includeAnalytics: raw.includeAnalytics !== false,
    includeSearch: raw.includeSearch !== false,
    includeErrors: raw.includeErrors !== false,
    includeUptime: raw.includeUptime !== false,
    includeDeployments: raw.includeDeployments !== false,
    lastSentAt: typeof raw.lastSentAt === 'string' ? raw.lastSentAt : null,
    lastSentStatus: raw.lastSentStatus === 'sent' || raw.lastSentStatus === 'failed' ? raw.lastSentStatus : null,
    lastSentError: typeof raw.lastSentError === 'string' ? raw.lastSentError.slice(0, 300) : null,
  };
}

async function readSetting(ownerEmail: string): Promise<DailyReportSettings> {
  if (isSupabaseServerConfigured()) {
    const response = await supabaseServiceFetch('/rest/v1/admin_settings?key=eq.' + SETTINGS_KEY + '&select=value&limit=1');
    const raw = await response.text();
    if (!response.ok) throw new Error('Unable to read daily report settings from Supabase (' + response.status + ').');
    const rows = raw ? JSON.parse(raw) as Array<{ value: unknown }> : [];
    return normalizeSettings(rows[0]?.value, ownerEmail);
  }
  const row = getDb().prepare('SELECT value FROM admin_settings WHERE key = ?').get(SETTINGS_KEY) as { value: string } | undefined;
  return normalizeSettings(row?.value, ownerEmail);
}

async function writeSetting(settings: DailyReportSettings, ownerEmail: string): Promise<void> {
  const now = new Date().toISOString();
  if (isSupabaseServerConfigured()) {
    const response = await supabaseServiceFetch('/rest/v1/admin_settings?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal', 'Content-Type': 'application/json' },
      body: JSON.stringify([{ key: SETTINGS_KEY, value: settings, is_public: false, updated_by: ownerEmail, updated_at: now }]),
    });
    if (!response.ok) throw new Error('Unable to save daily report settings to Supabase (' + response.status + ').');
    await response.text();
    return;
  }
  getDb().prepare(
    'INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at) VALUES (?, ?, 0, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, is_public=0, updated_by=excluded.updated_by, updated_at=excluded.updated_at'
  ).run(SETTINGS_KEY, JSON.stringify(settings), ownerEmail, now);
}

export async function getDailyReportSettings(ownerEmail: string): Promise<DailyReportSettings> {
  return readSetting(ownerEmail);
}

export async function saveDailyReportSettings(input: unknown, ownerEmail: string): Promise<DailyReportSettings> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('A valid report settings object is required.');
  const raw = input as Record<string, unknown>;
  const recipient = typeof raw.recipient === 'string' ? raw.recipient.trim().toLowerCase() : ownerEmail;
  if (!EMAIL_RE.test(recipient)) throw new Error('Enter a valid report recipient email address.');
  const current = await readSetting(ownerEmail);
  const next: DailyReportSettings = {
    ...current,
    enabled: raw.enabled === true,
    recipient,
    includeAnalytics: raw.includeAnalytics !== false,
    includeSearch: raw.includeSearch !== false,
    includeErrors: raw.includeErrors !== false,
    includeUptime: raw.includeUptime !== false,
    includeDeployments: raw.includeDeployments !== false,
  };
  await writeSetting(next, ownerEmail);
  return next;
}

function dateInIndia(daysAgo: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);
  const date = new Date(Date.UTC(year, month - 1, day - daysAgo));
  return date.toISOString().slice(0, 10);
}

async function loadNotifications(sinceIso: string): Promise<ReportNotification[]> {
  if (isSupabaseServerConfigured()) {
    const path = '/rest/v1/admin_notifications?created_at=gte.' + encodeURIComponent(sinceIso) +
      '&severity=in.(error,warning)&select=title,message,severity,related_type,related_id,created_at&order=created_at.desc&limit=50';
    const response = await supabaseServiceFetch(path);
    const raw = await response.text();
    if (!response.ok) throw new Error('Unable to read recent error notifications (' + response.status + ').');
    return raw ? JSON.parse(raw) as ReportNotification[] : [];
  }
  return getDb().prepare(
    "SELECT title, message, severity, related_type, related_id, created_at FROM admin_notifications WHERE created_at >= ? AND severity IN ('error','warning') ORDER BY created_at DESC LIMIT 50"
  ).all(sinceIso) as unknown as ReportNotification[];
}

async function loadLatestSeoScan(sinceIso: string): Promise<AuditRow | null> {
  if (isSupabaseServerConfigured()) {
    const path = '/rest/v1/admin_audit_logs?action=eq.seo.monitoring_run&created_at=gte.' + encodeURIComponent(sinceIso) +
      '&select=created_at,safe_metadata,target_id&order=created_at.desc&limit=1';
    const response = await supabaseServiceFetch(path);
    const raw = await response.text();
    if (!response.ok) throw new Error('Unable to read SEO monitoring history (' + response.status + ').');
    const rows = raw ? JSON.parse(raw) as AuditRow[] : [];
    return rows[0] || null;
  }
  return (getDb().prepare(
    "SELECT created_at, safe_metadata, target_id FROM admin_audit_logs WHERE action = 'seo.monitoring_run' AND created_at >= ? ORDER BY created_at DESC LIMIT 1"
  ).get(sinceIso) as AuditRow | undefined) || null;
}

async function checkEndpoint(url: string): Promise<{ url: string; ok: boolean; status: number | null; durationMs: number; error: string | null }> {
  const started = Date.now();
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(6000) });
    return { url, ok: response.ok, status: response.status, durationMs: Date.now() - started, error: response.ok ? null : 'HTTP ' + response.status };
  } catch (error) {
    return { url, ok: false, status: null, durationMs: Date.now() - started, error: error instanceof Error ? error.message : 'Request failed' };
  }
}

async function loadLatestDeployment(): Promise<string> {
  const token = process.env.VERCEL_TOKEN?.trim();
  const projectId = process.env.VERCEL_PROJECT_ID?.trim();
  if (!token || !projectId) return 'Vercel deployment details: unavailable (VERCEL_TOKEN or VERCEL_PROJECT_ID is not configured).';
  try {
    const team = process.env.VERCEL_TEAM_ID?.trim();
    const query = 'projectId=' + encodeURIComponent(projectId) + '&limit=1' + (team ? '&teamId=' + encodeURIComponent(team) : '');
    const response = await fetch('https://api.vercel.com/v6/deployments?' + query, {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return 'Vercel deployment details: unavailable (API HTTP ' + response.status + ').';
    const payload = await response.json() as { deployments?: Array<{ state?: string; url?: string; createdAt?: number; target?: string }> };
    const deployment = payload.deployments?.[0];
    if (!deployment) return 'No deployment record was returned by Vercel.';
    const when = deployment.createdAt ? new Date(deployment.createdAt).toISOString() : 'unknown time';
    return 'Latest deployment: ' + (deployment.target || 'environment') + ' · ' + (deployment.state || 'unknown') +
      ' · ' + (deployment.url || 'URL unavailable') + ' · ' + when;
  } catch (error) {
    return 'Vercel deployment details: unavailable (' + (error instanceof Error ? error.message : 'request failed') + ').';
  }
}

function metadataCounts(row: AuditRow | null): string {
  if (!row) return 'No SEO monitoring scan was recorded in the last 7 days.';
  const raw = parseValue(row.safe_metadata);
  return 'Latest SEO monitoring scan: ' + row.created_at +
    '\nIssues: ' + String(raw.issueCount ?? 'unknown') +
    ' · Critical: ' + String(raw.criticalCount ?? 'unknown') +
    ' · Warning: ' + String(raw.warningCount ?? 'unknown') +
    ' · Info: ' + String(raw.infoCount ?? 'unknown');
}


function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderReportHtml(sections: string[], siteUrl: string, reportDate: string): string {
  const heading = /^(GOOGLE ANALYTICS 4|GOOGLE SEARCH CONSOLE \/ SEO PERFORMANCE|BUGS, CRASHES & ADMIN ERRORS \(last 7 days\)|PUBLIC WEBSITE AVAILABILITY|DEPLOYMENT STATUS)$/;
  const groups: Array<{ title: string; lines: string[] }> = [];
  let current: { title: string; lines: string[] } = { title: 'REPORT OVERVIEW', lines: [] };
  for (const line of sections.slice(1)) {
    if (heading.test(line)) {
      if (current.lines.length || current.title !== 'REPORT OVERVIEW') groups.push(current);
      current = { title: line, lines: [] };
    } else if (line.trim()) current.lines.push(line);
  }
  if (current.lines.length) groups.push(current);
  const descriptions: Record<string, string> = {
    'GOOGLE ANALYTICS 4': 'How visitors used your website during the reporting period. Users are people, sessions are visits, and page views count pages opened.',
    'GOOGLE SEARCH CONSOLE / SEO PERFORMANCE': 'How your website appeared in Google Search. Impressions are appearances, clicks are visits from Google, CTR is the click rate, and average position is the average ranking position.',
    'BUGS, CRASHES & ADMIN ERRORS (last 7 days)': 'Warnings and errors recorded by NOVA Admin in the last 7 days. This is not a complete record of every visitor-side browser crash.',
    'PUBLIC WEBSITE AVAILABILITY': 'A live check of the homepage, robots.txt and sitemap.xml when this email was created. Response time is shown in milliseconds (ms).',
    'DEPLOYMENT STATUS': 'The latest deployment information available from Vercel. READY means the deployment completed; it does not by itself prove every page works correctly.',
  };
  const cards = groups.map((group) => {
    const description = descriptions[group.title] || 'Details collected from the connected website services.';
    const rows = group.lines.map((line) => {
      const safe = escapeHtml(line);
      const isIssue = /\b(ISSUE|ERROR|CRITICAL|WARNING|FAILED|UNAVAILABLE)\b/i.test(line);
      const isPass = /^PASS\b/i.test(line);
      const color = isIssue ? '#fca5a5' : isPass ? '#86efac' : '#cbd5e1';
      return '<tr><td style="padding-top:7px;padding-bottom:7px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.65;color:' + color + ';border-bottom:1px solid #263247;">' + safe + '</td></tr>';
    }).join('');
    return '<tr><td style="padding-top:10px;padding-bottom:10px;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#111c30;border:1px solid #263247;border-radius:12px;"><tr><td style="padding:15px 16px 5px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;font-weight:bold;letter-spacing:1px;color:#a5b4fc;">' + escapeHtml(group.title) + '</td></tr><tr><td style="padding:3px 16px 9px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.65;color:#94a3b8;">' + escapeHtml(description) + '</td></tr><tr><td style="padding-left:16px;padding-right:16px;padding-bottom:12px;"><table width="100%" cellpadding="0" cellspacing="0" border="0">' + rows + '</table></td></tr></table></td></tr>';
  }).join('');
  return '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="X-UA-Compatible" content="IE=edge"></head><body style="margin:0;padding:0;background-color:#080d18;"><table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080d18" style="background-color:#080d18;"><tr><td align="center" style="padding:24px 12px;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:620px;"><tr><td style="padding:24px 22px;background-color:#111c30;border:1px solid #263247;border-radius:16px 16px 0 0;"><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;font-weight:bold;letter-spacing:2px;color:#a5b4fc;">NOVA TOOLS · OPERATIONS BRIEF</p><h1 style="margin:10px 0 7px;font-family:Arial,Helvetica,sans-serif;font-size:25px;line-height:1.25;color:#f8fafc;">Daily Website Intelligence</h1><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#cbd5e1;">' + escapeHtml(reportDate) + ' · Prepared automatically by NOVA Admin</p><p style="margin:17px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#94a3b8;">Website: <a href="' + escapeHtml(siteUrl) + '" style="color:#a5b4fc;text-decoration:none;">' + escapeHtml(siteUrl) + '</a></p></td></tr>' + '<tr><td style="padding:14px 0 4px;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#17243a;border:1px solid #334155;border-radius:12px;"><tr><td style="padding:14px 16px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.7;color:#dbeafe;"><strong style="color:#f8fafc;">How to use this report</strong><br>Start with any red ISSUE or ERROR item. Green PASS means that particular check succeeded. If a section says unavailable, its data could not be retrieved; it does not mean the value was zero. Review the explanations under each heading for what the numbers mean.</td></tr></table></td></tr>' + cards + '<tr><td style="padding:18px 4px 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.7;color:#94a3b8;">Data is collected from connected services when this email is generated. Google Analytics and Search Console can report with a delay. The error list includes only events recorded by NOVA Admin, not every possible browser-side issue.</td></tr><tr><td style="padding:16px 4px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#64748b;">NOVA Tools · Daily Website Intelligence<br><a href="https://nova-tools-admin.vercel.app/" style="color:#a5b4fc;text-decoration:none;">Open NOVA Admin</a></td></tr></table></td></tr></table></body></html>';
}

export async function sendDailyWebsiteReport(ownerEmail: string, manual = false): Promise<{ ok: boolean; skipped?: boolean; message: string; sentAt?: string }> {
  const settings = await readSetting(ownerEmail);
  if (!manual && !settings.enabled) return { ok: true, skipped: true, message: 'Daily report delivery is disabled.' };
  const endDate = dateInIndia(3);
  const startDate = dateInIndia(9);
  const sinceIso = new Date(Date.now() - 7 * 86400_000).toISOString();
  const siteUrl = (process.env.NOVA_PUBLIC_URL || DEFAULT_SITE_URL).replace(/\/$/, '');
  const sections: string[] = [
    'NOVA TOOLS — DAILY WEBSITE INTELLIGENCE REPORT',
    'Generated: ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' (Asia/Kolkata)',
    'Reporting window: ' + startDate + ' to ' + endDate + ' (latest 7 complete days; Google reporting can be delayed)',
    'Website: ' + siteUrl,
    '',
  ];

  const tasks: Array<Promise<void>> = [];
  if (settings.includeAnalytics) tasks.push((async () => {
    const ga = await queryGa4Analytics(startDate, endDate);
    sections.push('GOOGLE ANALYTICS 4');
    if (ga.configured && 'totals' in ga && ga.totals && !ga.error) {
      sections.push('People who visited (users): ' + ga.totals.totalUsers + ' · Active users: ' + ga.totals.activeUsers +
        ' · Visits (sessions): ' + ga.totals.sessions + ' · Pages opened (views): ' + ga.totals.pageViews +
        ' · Engagement rate (visits with meaningful interaction): ' + (ga.totals.engagementRate * 100).toFixed(1) + '%');
      sections.push('Top pages: ' + (ga.topPages || []).slice(0, 5).map((p) => p.path + ' (' + p.pageViews + ' views)').join(' | '));
      sections.push('Traffic channels: ' + (ga.sources || []).slice(0, 5).map((p) => p.channel + ' (' + p.sessions + ' sessions)').join(' | '));
    } else sections.push('Data unavailable: ' + (ga.error || 'GA4 returned no totals.'));
    sections.push('');
  })());
  if (settings.includeSearch) tasks.push((async () => {
    const gsc = await querySearchConsole(startDate, endDate);
    sections.push('GOOGLE SEARCH CONSOLE / SEO PERFORMANCE');
    if (gsc.configured && 'totals' in gsc && gsc.totals && !gsc.error) {
      sections.push('Visits from Google (clicks): ' + gsc.totals.clicks + ' · Google search appearances (impressions): ' + gsc.totals.impressions +
        ' · Click rate (CTR): ' + (gsc.totals.ctr * 100).toFixed(2) + '% · Average Google position: ' + gsc.totals.position.toFixed(1));
      sections.push('Top queries: ' + (gsc.queries || []).slice(0, 5).map((p) => p.query + ' (' + p.clicks + ' clicks)').join(' | '));
      sections.push('Top pages: ' + (gsc.pages || []).slice(0, 5).map((p) => p.page + ' (' + p.clicks + ' clicks)').join(' | '));
      if (gsc.reportWarnings?.length) sections.push('Partial report warnings: ' + gsc.reportWarnings.join(' · '));
    } else sections.push('Data unavailable: ' + (gsc.error || 'Search Console returned no totals.'));
    sections.push(await loadLatestSeoScan(sinceIso).then(metadataCounts).catch((e) => 'SEO scan history unavailable: ' + (e instanceof Error ? e.message : 'read failed')));
    sections.push('');
  })());
  if (settings.includeErrors) tasks.push((async () => {
    sections.push('BUGS, CRASHES & ADMIN ERRORS (last 7 days)');
    try {
      const notifications = await loadNotifications(sinceIso);
      sections.push('Recorded warning/error events: ' + notifications.length);
      if (!notifications.length) sections.push('No warning/error notifications were recorded in this period.');
      notifications.slice(0, 12).forEach((item) => {
        sections.push('[' + item.severity.toUpperCase() + '] ' + item.title + ' — ' +
          item.message.replace(/\s+/g, ' ').slice(0, 260) + ' · ' + item.created_at);
      });
    } catch (error) {
      sections.push('Error feed unavailable: ' + (error instanceof Error ? error.message : 'read failed'));
    }
    sections.push('');
  })());
  if (settings.includeUptime) tasks.push((async () => {
    sections.push('PUBLIC WEBSITE AVAILABILITY');
    const checks = await Promise.all([
      checkEndpoint(siteUrl),
      checkEndpoint(siteUrl + '/robots.txt'),
      checkEndpoint(siteUrl + '/sitemap.xml'),
    ]);
    checks.forEach((check) => sections.push((check.ok ? 'PASS' : 'ISSUE') + ' · ' + check.url +
      ' · ' + (check.status ?? 'timeout') + ' · ' + check.durationMs + 'ms' + (check.error ? ' · ' + check.error : '')));
    sections.push('');
  })());
  if (settings.includeDeployments) tasks.push((async () => {
    sections.push('DEPLOYMENT STATUS');
    sections.push(await loadLatestDeployment());
    sections.push('');
  })());

  await Promise.all(tasks);
  sections.push('ADMIN PANEL: https://nova-tools-admin.vercel.app/');
  sections.push('This report uses connected data sources only. Missing integrations and failed requests are labelled unavailable; they are not treated as zero.');
  const result = await sendResendEmail({
    to: settings.recipient,
    subject: 'NOVA Daily Website Report — ' + dateInIndia(1),
    text: sections.join('\n'),
    html: renderReportHtml(sections, siteUrl, dateInIndia(1)),
  });
  if (!result.ok) {
    const failed = { ...settings, lastSentStatus: 'failed' as const, lastSentError: result.error };
    await writeSetting(failed, ownerEmail).catch(() => undefined);
    return { ok: false, message: result.error };
  }
  const sentAt = new Date().toISOString();
  await writeSetting({ ...settings, lastSentAt: sentAt, lastSentStatus: 'sent', lastSentError: null }, ownerEmail);
  return { ok: true, message: 'Daily website report email accepted by Resend.', sentAt };
}
