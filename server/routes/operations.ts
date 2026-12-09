import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireOwner } from '../auth.ts';
import { isSupabaseServerConfigured, supabaseServiceFetch, createNotification } from '../db.ts';
import { sendResendEmail } from '../integrations.ts';
import { getNovaSourceSnapshot } from '../novaSource.ts';

type Row = Record<string, any>;
type Preferences = {
  emailNotificationsEnabled: boolean;
  notificationEmail: string;
  slaHours: number;
};

const DEFAULT_PREFS: Preferences = {
  emailNotificationsEnabled: false,
  notificationEmail: process.env.RESEND_INBOX_EMAIL?.trim() || '',
  slaHours: 24,
};
const STAGES = ['new', 'in_progress', 'waiting', 'resolved'] as const;
type Stage = (typeof STAGES)[number];

async function requestSupabase<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await supabaseServiceFetch(path, init);
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}): ${raw.slice(0, 240)}`);
  }
  return raw ? JSON.parse(raw) as T : [] as unknown as T;
}

function requireSupabase(res: Response): boolean {
  if (isSupabaseServerConfigured()) return true;
  res.status(503).json({ error: 'The Operations Suite requires the connected Supabase database for persistent storage.' });
  return false;
}

function safePreferences(value: unknown): Preferences {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const hours = Number(input.slaHours);
  const email = typeof input.notificationEmail === 'string' ? input.notificationEmail.trim().slice(0, 200) : DEFAULT_PREFS.notificationEmail;
  return {
    emailNotificationsEnabled: input.emailNotificationsEnabled === true,
    notificationEmail: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : '',
    slaHours: [4, 8, 12, 24, 48].includes(hours) ? hours : 24,
  };
}

async function getPreferences(): Promise<Preferences> {
  const rows = await requestSupabase<Array<{ value: unknown }>>(
    '/rest/v1/admin_settings?key=eq.support_ops_preferences&select=value&limit=1'
  );
  if (!rows[0]) return { ...DEFAULT_PREFS };
  const raw = rows[0]?.value;
  if (typeof raw === 'string') {
    try { return safePreferences(JSON.parse(raw)); } catch { return DEFAULT_PREFS; }
  }
  return safePreferences(raw);
}

async function getRows<T extends Row = Row>(table: string, query: string): Promise<T[]> {
  return requestSupabase<T[]>(`/rest/v1/${table}?${query}`);
}

async function writeAudit(actor: string, action: string, targetType: string, targetId: string, metadata: Row = {}) {
  const safeMetadata = Object.fromEntries(Object.entries(metadata).filter(([key]) => !/(token|secret|password|key)/i.test(key)));
  await requestSupabase('/rest/v1/admin_audit_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([{
      id: crypto.randomUUID(), actor_id: actor, action, target_type: targetType,
      target_id: targetId, result: 'success', safe_metadata: safeMetadata,
      created_at: new Date().toISOString(),
    }]),
  });
}

function normalizeStage(message: Row): Stage {
  if (STAGES.includes(message.workflow_stage)) return message.workflow_stage;
  if (message.status === 'archived') return 'resolved';
  if (message.status === 'read') return 'in_progress';
  return 'new';
}

function enrichSla(message: Row, slaHours: number) {
  const due = message.sla_due_at
    ? new Date(message.sla_due_at).getTime()
    : new Date(message.created_at).getTime() + slaHours * 3600_000;
  const stage = normalizeStage(message);
  const remainingMs = due - Date.now();
  return {
    ...message,
    workflow_stage: stage,
    sla_due_at: new Date(due).toISOString(),
    sla_state: stage === 'resolved' ? 'resolved' : remainingMs < 0 ? 'overdue' : remainingMs < 4 * 3600_000 ? 'due_soon' : 'on_track',
    sla_remaining_ms: stage === 'resolved' ? null : remainingMs,
  };
}

async function getMessageRows(): Promise<Row[]> {
  return getRows('admin_contact_messages',
    'select=id,ticket_id,category,subject,priority,tags,sender_name,sender_email,message,status,delivery_status,replied_at,created_at,workflow_stage,sla_due_at,resolved_at&order=created_at.desc&limit=5000');
}

export async function sendNewContactAlert(message: {
  ticketId: string; senderName: string; senderEmail: string; category: string; subject?: string; body: string;
}): Promise<void> {
  if (!isSupabaseServerConfigured() || !process.env.RESEND_API_KEY?.trim()) return;
  try {
    const prefs = await getPreferences();
    if (!prefs.emailNotificationsEnabled || !prefs.notificationEmail) return;
    const result = await sendResendEmail({
      to: prefs.notificationEmail,
      subject: `NOVA: New ${message.category} message · ${message.ticketId}`,
      text: [
        'A new message arrived in the NOVA Control Center.',
        `Ticket: ${message.ticketId}`,
        `From: ${message.senderName || message.senderEmail} <${message.senderEmail}>`,
        `Category: ${message.category}`,
        `Subject: ${message.subject || '(no subject)'}`,
        '',
        message.body.slice(0, 1800),
        '',
        'Open the inbox: https://nova-tools-admin.vercel.app',
      ].join('\n'),
    });
    if (!result.ok) {
      createNotification({
        title: 'Email notification failed',
        message: `New ticket ${message.ticketId} was saved, but the admin alert could not be delivered.`,
        severity: 'warning', relatedType: 'inbox', relatedId: message.ticketId,
      });
    }
  } catch {
    // Inbox intake must never fail because an optional alert provider is unavailable.
  }
}

export function createOperationsRouter(): Router {
  const router = Router();

  // Public customer feedback endpoint. The high-entropy token is stored only as a SHA-256 hash.
  router.post('/support/feedback', async (req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const rating = Number(req.body?.rating);
    const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim().slice(0, 1000) : '';
    if (token.length < 30 || token.length > 200 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'A valid feedback token and a rating from 1 to 5 are required.' });
      return;
    }
    if (!requireSupabase(res)) return;
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const invites = await getRows('admin_support_satisfaction',
        `token_hash=eq.${tokenHash}&select=id,submitted_at&limit=1`);
      if (!invites[0]) { res.status(404).json({ error: 'This feedback link is invalid or expired.' }); return; }
      if (invites[0].submitted_at) { res.status(409).json({ error: 'Feedback has already been submitted for this link.' }); return; }
      const updated = await requestSupabase<Row[]>('/rest/v1/admin_support_satisfaction?id=eq.' + encodeURIComponent(invites[0].id) + '&submitted_at=is.null', {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ rating, feedback: feedback || null, submitted_at: new Date().toISOString() }),
      });
      if (!updated.length) { res.status(409).json({ error: 'Feedback has already been submitted.' }); return; }
      res.status(201).json({ ok: true, message: 'Thank you for helping us improve NOVA support.' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save feedback.' });
    }
  });

  const admin = Router();
  admin.use(requireOwner);

  admin.get('/ops/overview', async (_req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    try {
      const [messages, ratings, audit, preferences] = await Promise.all([
        getMessageRows(),
        getRows('admin_support_satisfaction', 'select=id,message_id,ticket_id,rating,feedback,invited_at,submitted_at,created_at&order=created_at.desc&limit=2000'),
        getRows('admin_audit_logs', 'select=id,actor_id,action,target_type,target_id,result,safe_metadata,created_at&order=created_at.desc&limit=60'),
        getPreferences(),
      ]);
      const enriched = messages.map((m) => enrichSla(m, preferences.slaHours));
      const responded = messages.filter((m) => m.replied_at);
      const responseMs = responded.map((m) => Math.max(0, new Date(m.replied_at).getTime() - new Date(m.created_at).getTime())).filter(Number.isFinite);
      const submitted = ratings.filter((r) => r.submitted_at && Number.isInteger(Number(r.rating)));
      const averageRating = submitted.length
        ? Number((submitted.reduce((sum, r) => sum + Number(r.rating), 0) / submitted.length).toFixed(2))
        : null;
      const open = enriched.filter((m) => m.workflow_stage !== 'resolved');
      const nowMs = Date.now();
      const last7Messages = messages.filter((m) => nowMs - new Date(m.created_at).getTime() <= 7 * 86400_000).length;
      const last30Messages = messages.filter((m) => nowMs - new Date(m.created_at).getTime() <= 30 * 86400_000).length;
      const dailyActivity = Array.from({ length: 7 }, (_, index) => {
        const date = new Date();
        date.setDate(date.getDate() - (6 - index));
        const key = date.toISOString().slice(0, 10);
        return { date: key, count: messages.filter((m) => m.created_at.slice(0, 10) === key).length };
      });
      const categories = messages.reduce<Record<string, number>>((counts, message) => {
        const category = String(message.category || 'General');
        counts[category] = (counts[category] || 0) + 1;
        return counts;
      }, {});
      res.json({
        stats: {
          total: messages.length,
          last7Messages,
          last30Messages,
          dailyActivity,
          categories,
          open: open.length,
          overdue: open.filter((m) => m.sla_state === 'overdue').length,
          dueSoon: open.filter((m) => m.sla_state === 'due_soon').length,
          resolved: enriched.filter((m) => m.workflow_stage === 'resolved').length,
          averageResponseMs: responseMs.length ? Math.round(responseMs.reduce((a, b) => a + b, 0) / responseMs.length) : null,
          satisfactionAverage: averageRating,
          satisfactionResponses: submitted.length,
          satisfactionInvites: ratings.length,
          resolutionRate: messages.length ? Number((enriched.filter((m) => m.workflow_stage === 'resolved').length / messages.length * 100).toFixed(1)) : 0,
        },
        messages: enriched,
        audit,
        satisfaction: ratings,
        preferences,
        generatedAt: new Date().toISOString(),
        persistence: 'supabase',
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load Operations Suite.' });
    }
  });

  admin.get('/ops/board', async (_req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    try {
      const [messages, preferences] = await Promise.all([getMessageRows(), getPreferences()]);
      res.json({ messages: messages.map((m) => enrichSla(m, preferences.slaHours)), stages: STAGES });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load workflow board.' }); }
  });

  admin.patch('/ops/board/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').slice(0, 80);
    const stage = req.body?.stage as Stage;
    if (!STAGES.includes(stage)) { res.status(400).json({ error: 'Stage must be new, in_progress, waiting, or resolved.' }); return; }
    if (!requireSupabase(res)) return;
    try {
      const existing = await getRows('admin_contact_messages', 'id=eq.' + encodeURIComponent(id) + '&select=id,workflow_stage&limit=1');
      if (!existing[0]) { res.status(404).json({ error: 'Ticket not found.' }); return; }
      const patch: Row = {
        workflow_stage: stage,
        status: stage === 'resolved' ? 'archived' : stage === 'new' ? 'unread' : 'read',
        resolved_at: stage === 'resolved' ? new Date().toISOString() : null,
      };
      if (req.body?.slaDueAt !== undefined) {
        const due = new Date(String(req.body.slaDueAt));
        if (Number.isNaN(due.getTime())) { res.status(400).json({ error: 'Invalid SLA deadline.' }); return; }
        patch.sla_due_at = due.toISOString();
      }
      patch.resolved_at = stage === 'resolved' ? new Date().toISOString() : null;
      const rows = await requestSupabase<Row[]>('/rest/v1/admin_contact_messages?id=eq.' + encodeURIComponent(id), {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(patch),
      });
      if (!rows.length) { res.status(404).json({ error: 'Ticket not found.' }); return; }
      await writeAudit(req.owner!.email, 'inbox.workflow_stage', 'contact_message', id, { stage });
      res.json({ ok: true, message: rows[0] });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update ticket workflow.' }); }
  });

  admin.get('/ops/customers', async (_req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    try {
      const messages = await getMessageRows();
      const map = new Map<string, Row>();
      for (const m of messages) {
        const email = String(m.sender_email || '').toLowerCase();
        if (!email) continue;
        const customer = map.get(email) || {
          email, name: m.sender_name || email, totalTickets: 0, openTickets: 0,
          lastContactAt: m.created_at, categories: new Set<string>(), tickets: [],
        };
        customer.totalTickets += 1;
        if (normalizeStage(m) !== 'resolved') customer.openTickets += 1;
        if (new Date(m.created_at).getTime() > new Date(customer.lastContactAt).getTime()) customer.lastContactAt = m.created_at;
        customer.categories.add(m.category || 'General');
        customer.tickets.push({
          id: m.id, ticket_id: m.ticket_id, subject: m.subject || '(no subject)',
          category: m.category, stage: normalizeStage(m), created_at: m.created_at,
          message: m.message, priority: m.priority || 'normal',
        });
        map.set(email, customer);
      }
      const customers: Row[] = [...map.values()].map((c): Row => ({
        ...c,
        categories: Array.from(c.categories as Set<string>),
        tickets: (c.tickets as Row[]).sort((a: Row, b: Row) => String(b.created_at).localeCompare(String(a.created_at))),
      }));
      customers.sort((a, b) => Number(b.totalTickets) - Number(a.totalTickets) || String(b.lastContactAt).localeCompare(String(a.lastContactAt)));
      res.json({ customers });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load customer profiles.' }); }
  });

  admin.get('/ops/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100).toLowerCase() : '';
    if (q.length < 2) { res.json({ results: [] }); return; }
    if (!requireSupabase(res)) return;
    try {
      const [messages, logs, snapshot] = await Promise.all([
        getMessageRows(),
        getRows('admin_audit_logs', 'select=id,action,target_type,target_id,created_at&order=created_at.desc&limit=500'),
        getNovaSourceSnapshot(false).catch(() => ({ tools: [] as Row[] })),
      ]);
      const results: Row[] = [];
      for (const m of messages) {
        if ([m.ticket_id, m.sender_name, m.sender_email, m.subject, m.message, m.category].some((v) => String(v || '').toLowerCase().includes(q))) {
          results.push({ type: 'ticket', id: m.id, title: m.subject || m.ticket_id, subtitle: m.sender_email, url: 'inbox', createdAt: m.created_at });
        }
      }
      for (const t of snapshot.tools) {
        if ([t.name, t.slug, t.category, t.description].some((v) => String(v || '').toLowerCase().includes(q))) {
          results.push({ type: 'tool', id: t.id, title: t.name, subtitle: t.slug, url: 'tools' });
        }
      }
      for (const l of logs) {
        if ([l.action, l.target_type, l.target_id].some((v) => String(v || '').toLowerCase().includes(q))) {
          results.push({ type: 'activity', id: l.id, title: l.action, subtitle: l.target_type + ' · ' + l.target_id, url: 'security', createdAt: l.created_at });
        }
      }
      res.json({ results: results.slice(0, 40) });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Global search failed.' }); }
  });

  admin.get('/ops/preferences', async (_req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    try { res.json({ preferences: await getPreferences(), resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()) }); }
    catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load support preferences.' }); }
  });

  admin.put('/ops/preferences', async (req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    const preferences = safePreferences(req.body?.preferences);
    if (req.body?.preferences?.emailNotificationsEnabled && !preferences.notificationEmail) {
      res.status(400).json({ error: 'Enter a valid notification email before enabling alerts.' }); return;
    }
    try {
      await requestSupabase('/rest/v1/admin_settings?on_conflict=key', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([{
          key: 'support_ops_preferences', value: preferences, is_public: false,
          updated_by: req.owner!.email, updated_at: new Date().toISOString(),
        }]),
      });
      await writeAudit(req.owner!.email, 'support.preferences_update', 'support_preferences', 'support_ops_preferences', { emailNotificationsEnabled: preferences.emailNotificationsEnabled, slaHours: preferences.slaHours });
      res.json({ ok: true, preferences });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save support preferences.' }); }
  });

  admin.post('/ops/notifications/test', async (req: Request, res: Response) => {
    const to = typeof req.body?.to === 'string' ? req.body.to.trim().slice(0, 200) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) { res.status(400).json({ error: 'Enter a valid destination email.' }); return; }
    if (!requireSupabase(res)) return;
    try {
      const sent = await sendResendEmail({
        to, subject: 'NOVA Control Center · Notification test',
        text: 'This is a test notification from your NOVA Control Center. Email delivery is configured.',
      });
      if (!sent.ok) { res.status(sent.status).json({ error: sent.error }); return; }
      await writeAudit(req.owner!.email, 'support.notification_test', 'email', to);
      res.json({ ok: true, messageId: sent.messageId });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Test notification failed.' }); }
  });

  admin.post('/ops/satisfaction/invite/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').slice(0, 80);
    if (!requireSupabase(res)) return;
    try {
      const rows = await getRows('admin_contact_messages', 'id=eq.' + encodeURIComponent(id) + '&select=id,ticket_id,sender_name,sender_email&limit=1');
      const message = rows[0];
      if (!message) { res.status(404).json({ error: 'Ticket not found.' }); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(message.sender_email || ''))) {
        res.status(400).json({ error: 'This ticket has no valid customer email address.' }); return;
      }
      const token = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const invite = {
        id: crypto.randomUUID(), message_id: message.id, ticket_id: message.ticket_id,
        token_hash: tokenHash, invited_at: new Date().toISOString(), created_at: new Date().toISOString(),
      };
      await requestSupabase('/rest/v1/admin_support_satisfaction', {
        method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([invite]),
      });
      const base = (process.env.ADMIN_PUBLIC_URL || 'https://nova-tools-admin.vercel.app').replace(/\/$/, '');
      const sent = await sendResendEmail({
        to: message.sender_email,
        subject: `How was your NOVA support experience? · ${message.ticket_id}`,
        text: `Hi ${message.sender_name || 'there'},\n\nYour NOVA support ticket ${message.ticket_id} has been handled. Please share a quick rating so we can improve.\n\nRate your experience: ${base}/feedback?token=${encodeURIComponent(token)}\n\nThank you,\nNOVA Tools Support`,
      });
      if (!sent.ok) {
        await requestSupabase('/rest/v1/admin_support_satisfaction?id=eq.' + encodeURIComponent(invite.id), { method: 'DELETE' });
        res.status(sent.status).json({ error: sent.error }); return;
      }
      await writeAudit(req.owner!.email, 'support.satisfaction_invite', 'contact_message', message.ticket_id);
      res.json({ ok: true, message: 'Feedback invitation sent.' });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to send feedback invitation.' }); }
  });

  admin.get('/ops/backup', async (_req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    try {
      const [messages, replies, satisfaction, settings, audit] = await Promise.all([
        getRows('admin_contact_messages', 'select=*&order=created_at.asc&limit=10000'),
        getRows('admin_message_replies', 'select=*&order=created_at.asc&limit=20000'),
        getRows('admin_support_satisfaction', 'select=*&order=created_at.asc&limit=10000'),
        getRows('admin_settings', 'select=*&order=updated_at.asc&limit=500'),
        getRows('admin_audit_logs', 'select=*&order=created_at.asc&limit=20000'),
      ]);
      const backup = {
        format: 'nova-control-center-backup', version: 1, exportedAt: new Date().toISOString(),
        tables: { admin_contact_messages: messages, admin_message_replies: replies, admin_support_satisfaction: satisfaction, admin_settings: settings, admin_audit_logs: audit },
      };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="nova-admin-backup-${new Date().toISOString().slice(0, 10)}.json"`);
      res.json(backup);
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to create backup.' }); }
  });

  admin.post('/ops/backup/restore', async (req: Request, res: Response) => {
    if (!requireSupabase(res)) return;
    const backup = req.body;
    if (!backup || backup.format !== 'nova-control-center-backup' || backup.version !== 1 || !backup.tables || typeof backup.tables !== 'object') {
      res.status(400).json({ error: 'Unsupported backup file. Choose a NOVA Control Center backup (version 1).' }); return;
    }
    const specs: Array<{ key: string; conflict: string; max: number }> = [
      { key: 'admin_contact_messages', conflict: 'id', max: 10000 },
      { key: 'admin_message_replies', conflict: 'id', max: 20000 },
      { key: 'admin_support_satisfaction', conflict: 'id', max: 10000 },
      { key: 'admin_settings', conflict: 'key', max: 500 },
      { key: 'admin_audit_logs', conflict: 'id', max: 20000 },
    ];
    const rows = specs.map((s) => {
      const value = backup.tables[s.key];
      return { ...s, rows: Array.isArray(value) ? value : null };
    });
    if (rows.some((r) => !r.rows || r.rows.length > r.max || r.rows.some((row) =>
      !row || typeof row !== 'object' || Array.isArray(row) || typeof (row as Row)[r.conflict] !== 'string'
    ))) {
      res.status(400).json({ error: 'Backup contains an invalid table, row, key, or exceeds safe row limits.' }); return;
    }
    try {
      let restored = 0;
      for (const item of rows) {
        if (!item.rows!.length) continue;
        await requestSupabase(`/rest/v1/${item.key}?on_conflict=${item.conflict}`, {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(item.rows),
        });
        restored += item.rows!.length;
      }
      await writeAudit(req.owner!.email, 'support.backup_restore', 'database_backup', 'full', { restoredRows: restored });
      res.json({ ok: true, restoredRows: restored, note: 'Backup rows were merged. Existing rows not present in the backup were not deleted.' });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Backup restore failed.' }); }
  });

  router.use('/admin', admin);
  return router;
}
