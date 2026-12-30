import crypto from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  getDb,
  getDbDiagnostics,
  recordAuditLog,
  createNotification,
  isSupabaseServerConfigured,
  supabaseServiceFetch,
} from '../db.ts';
import type {
  AdminCategoryRecord,
  AdminContentRecord,
  AdminContentRevisionRecord,
  AdminContactMessageRecord,
  AdminMessageReplyRecord,
  AdminModerationActionRecord,
  AdminAuditLogRecord,
  AdminNotificationRecord,
  AdminToolOverrideRecord,
  AdminSettingRecord,
} from '../db.ts';
import {
  authenticateOwner,
  claimLocalOwner,
  getAuthStatus,
  getClientIp,
  getOwnerEmail,
  isAuthRateLimited,
  requireOwner,
  verifyBearerToken,
} from '../auth.ts';
import {
  fetchLiveToolRatings,
  fetchRepoRawFile,
  getNovaSourceSnapshot,
  runPublicWebsiteAudit,
} from '../novaSource.ts';
import {
  checkAllIntegrations,
  commitToNovaGitHub,
  syncCmsPublicationOnNovaGitHub,
  queryGa4Analytics,
  querySearchConsole,
  inspectSearchConsoleUrl,
  sendResendEmail,
} from '../integrations.ts';
import { getEnvironmentManifest } from '../env.ts';
import { sendNewContactAlert } from './operations.ts';
import { getDailyReportSettings, saveDailyReportSettings, sendDailyWebsiteReport } from '../dailyReport.ts';

function cleanStr(val: unknown, max = 500): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function validSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length >= 2 && slug.length <= 100;
}


function parseStoredJson<T>(value: unknown, fallback: T): T {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value as T;
  try { return JSON.parse(value) as T; }
  catch { return fallback; }
}

async function supabaseJson<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await supabaseServiceFetch(path, init);
  const raw = await response.text();
  if (!response.ok) throw new Error(`Supabase REST request failed (${response.status}): ${raw.slice(0, 300)}`);
  return raw ? JSON.parse(raw) as T : [] as unknown as T;
}

async function writeAdminAudit(ownerEmail: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}): Promise<void> {
  if (!isSupabaseServerConfigured()) return;
  const safeMetadata = Object.fromEntries(Object.entries(metadata).filter(([key]) => !/(token|secret|password|key)/i.test(key)));
  await supabaseJson('/rest/v1/admin_audit_logs', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([{
      actor_id: ownerEmail, action, target_type: targetType, target_id: targetId,
      result: 'success', safe_metadata: safeMetadata, created_at: new Date().toISOString(),
    }]),
  });
}

function resolveDateRange(range: string, customStart?: string, customEnd?: string): { startDate: string; endDate: string } {
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  if (range === 'today') return { startDate: 'today', endDate: 'today' };
  if (range === '7d') return { startDate: '7daysAgo', endDate: 'today' };
  if (range === '30d') return { startDate: '30daysAgo', endDate: 'today' };
  if (range === '90d') return { startDate: '90daysAgo', endDate: 'today' };
  if (range === 'custom' && customStart && customEnd && /^\d{4}-\d{2}-\d{2}$/.test(customStart) && /^\d{4}-\d{2}-\d{2}$/.test(customEnd)) {
    return { startDate: customStart, endDate: customEnd };
  }
  const sevenDays = new Date(today.getTime() - 7 * 86400_000);
  return { startDate: fmt(sevenDays), endDate: fmt(today) };
}

export function createApiRouter(): Router {
  const router = Router();

  // Health probe
  router.get('/health', (_req: Request, res: Response) => {
    const authStatus = getAuthStatus();
    res.json({
      ok: true,
      service: 'nova-control-center',
      timestamp: new Date().toISOString(),
      persistence: getDbDiagnostics(),
      auth: {
        supabaseConfigured: authStatus.supabaseConfigured,
        sessionSecretConfigured: authStatus.sessionSecretConfigured,
      },
    });
  });

  // Public auth status (reveals zero secrets)
  router.get('/auth/status', (_req: Request, res: Response) => {
    res.json(getAuthStatus());
  });

  // First-run local owner claim (only active when Supabase & ADMIN_PASSCODE are not set and no credential is claimed)
  router.post('/auth/claim', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (isAuthRateLimited(ip)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait 15 minutes.' });
      return;
    }
    const email = cleanStr(req.body?.email, 200);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    try {
      const result = await claimLocalOwner(email, password);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to claim owner credential.' });
    }
  });

  // Owner sign-in
  router.post('/auth/login', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (isAuthRateLimited(ip)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait 15 minutes.' });
      return;
    }
    const email = cleanStr(req.body?.email, 200);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await authenticateOwner(email, password);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ token: result.token, owner: result.owner });
  });

  // Validate current session
  router.get('/auth/session', async (req: Request, res: Response) => {
    const owner = await verifyBearerToken(req.headers.authorization);
    if (!owner) {
      res.status(401).json({ authenticated: false, error: 'Session invalid or expired.' });
      return;
    }
    res.json({ authenticated: true, owner });
  });

  // Logout audit recording
  router.post('/auth/logout', async (req: Request, res: Response) => {
    const owner = await verifyBearerToken(req.headers.authorization);
    if (owner) {
      recordAuditLog({
        actorId: owner.email,
        action: 'auth.logout',
        targetType: 'auth_session',
        targetId: owner.email,
        result: 'success',
      });
    }
    res.json({ ok: true });
  });

  // Public contact intake bridge (allows Nova-Tools contact API or webhook with shared secret or disabled unless needed)
  router.post('/contact/ingest', async (req: Request, res: Response) => {
    const ingestSecret = process.env.CONTACT_INGEST_SECRET?.trim();
    if (!ingestSecret || req.headers['x-nova-ingest-secret'] !== ingestSecret) {
      res.status(403).json({ error: 'Unauthorized contact ingest request.' });
      return;
    }
    const category = cleanStr(req.body?.category, 60) || 'General';
    const senderName = cleanStr(req.body?.name, 100);
    const senderEmail = cleanStr(req.body?.email, 200).toLowerCase();
    const message = cleanStr(req.body?.message, 5000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(senderEmail) || message.length < 5) {
      res.status(400).json({ error: 'Invalid contact payload.' });
      return;
    }
    const id = crypto.randomUUID();
    const ticketId = `NOVA-${id.slice(0, 8).toUpperCase()}`;
    const now = new Date().toISOString();
    const row = {
      id, ticket_id: ticketId, category, subject: '', priority: 'normal', tags: [], internal_notes: [],
      sender_name: senderName, sender_email: senderEmail, message,
      status: 'unread', delivery_status: 'received', created_at: now,
    };
    try {
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_contact_messages', {
          method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([row]),
        });
        try {
          await supabaseJson('/rest/v1/admin_notifications', {
            method: 'POST', headers: { Prefer: 'return=minimal' },
            body: JSON.stringify([{
              id: crypto.randomUUID(), title: `New Contact Message (${ticketId})`,
              message: `${senderName || senderEmail} sent a ${category} inquiry.`,
              severity: 'info', related_type: 'inbox', related_id: id, status: 'unread', created_at: now,
            }]),
          });
          await writeAdminAudit('public_contact_form', 'inbox.contact_ingest', 'contact_message', ticketId, { category });
        } catch {
          // The saved customer message remains valid even if the optional activity notification fails.
        }
      } else {
        getDb().prepare(
          'INSERT INTO admin_contact_messages (id, ticket_id, category, sender_name, sender_email, message, status, delivery_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, ticketId, category, senderName, senderEmail, message, 'unread', 'received', now);
        createNotification({
          title: `New Contact Message (${ticketId})`,
          message: `${senderName || senderEmail} sent a ${category} inquiry.`,
          severity: 'info', relatedType: 'inbox', relatedId: id,
        });
        recordAuditLog({ actorId: 'public_contact_form', action: 'inbox.contact_ingest', targetType: 'contact_message', targetId: ticketId, result: 'success' });
      }
      await sendNewContactAlert({ ticketId, senderName, senderEmail, category, body: message });
      res.status(201).json({ ok: true, id, ticketId, persisted: isSupabaseServerConfigured() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save contact message.' });
    }
  });

  // All /api/admin/* endpoints strictly require verified owner authentication
  const admin = Router();
  admin.use(requireOwner);

  // 1. Dashboard Overview
  admin.get('/dashboard', async (req: Request, res: Response) => {
    try {
      const range = cleanStr(req.query.range, 20) || '30d';
      const customStart = cleanStr(req.query.startDate, 20);
      const customEnd = cleanStr(req.query.endDate, 20);
      const { startDate, endDate } = resolveDateRange(range, customStart, customEnd);

      const db = getDb();

      // Run catalog snapshot, integration health checks, and GA4 query concurrently so
      // serverless functions finish well within Vercel's timeout budget.
      const [snapshot, integrations, ga4] = await Promise.all([
        getNovaSourceSnapshot(false),
        checkAllIntegrations().catch(() => []),
        queryGa4Analytics(startDate, endDate).catch((err) => ({
          configured: false,
          optional: true,
          measurementId: 'G-X5PB7K7H9N',
          error: err instanceof Error ? err.message : 'Google Analytics not configured',
        })),
      ]);

      const overrides = db.prepare('SELECT * FROM admin_tool_overrides').all() as unknown as AdminToolOverrideRecord[];
      const overrideMap = new Map(overrides.map((o) => [o.tool_id, o]));

      let activeTools = 0;
      let disabledTools = 0;
      let archivedTools = 0;
      const categoryCounts = new Map<string, number>();

      for (const tool of snapshot.tools) {
        const ov = overrideMap.get(tool.id);
        const status = ov?.status || 'active';
        if (status === 'active') activeTools++;
        else if (status === 'disabled') disabledTools++;
        else archivedTools++;
        categoryCounts.set(tool.suite, (categoryCounts.get(tool.suite) || 0) + 1);
      }

      // Fast bounded sample of up to 10 popular/featured tools with a 2.8s timeout for dashboard overview
      const featuredSlugs = snapshot.tools.filter((t) => t.popular || t.featured).slice(0, 10).map((t) => t.slug);
      const ratingsRes = await fetchLiveToolRatings(featuredSlugs, false, 2800).catch(() => ({
        ratings: [],
        source: 'unavailable' as const,
        error: 'Ratings lookup timed out.',
      }));
      const totalRatingsCount = ratingsRes.ratings.reduce((sum, r) => sum + r.count, 0);
      const weightedSum = ratingsRes.ratings.reduce((sum, r) => sum + r.average * r.count, 0);
      const averageRating = totalRatingsCount > 0 ? Number((weightedSum / totalRatingsCount).toFixed(2)) : null;

      const unreadMessages = (
        db.prepare("SELECT COUNT(*) as c FROM admin_contact_messages WHERE status = 'unread'").get() as { c: number }
      ).c;
      const unreadNotifications = isSupabaseServerConfigured()
        ? (await supabaseJson<Array<{ id: string }>>('/rest/v1/admin_notifications?status=eq.unread&select=id')).length
        : (db.prepare("SELECT COUNT(*) as c FROM admin_notifications WHERE status = 'unread'").get() as { c: number }).c;
      const recentAuditLogs = db
        .prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 10')
        .all() as unknown as AdminAuditLogRecord[];

      res.json({
        generatedAt: new Date().toISOString(),
        dateRange: { range, startDate, endDate },
        catalog: {
          totalTools: snapshot.tools.length,
          activeTools,
          disabledTools,
          archivedTools,
          totalCategories: snapshot.suites.length,
          totalGuides: snapshot.guides.length,
          sitemapUrls: snapshot.sitemapUrls.length,
          repoError: snapshot.error,
          categoryDistribution: snapshot.suites.map((s) => ({
            id: s.id,
            name: s.name,
            accentColor: s.accentColor,
            toolCount: categoryCounts.get(s.id) || 0,
          })),
        },
        ratings: {
          source: ratingsRes.source,
          sampledTools: ratingsRes.ratings.length,
          totalRatings: totalRatingsCount,
          averageRating,
          topRated: [...ratingsRes.ratings]
            .filter((r) => r.count > 0)
            .sort((a, b) => b.count - a.count || b.average - a.average)
            .slice(0, 8),
        },
        inbox: {
          unreadCount: unreadMessages,
        },
        notifications: {
          unreadCount: unreadNotifications,
        },
        analytics: ga4,
        integrations,
        recentActivity: recentAuditLogs,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load dashboard overview.' });
    }
  });

  // 2. Tool Management
  admin.get('/tools', async (_req: Request, res: Response) => {
    try {
      const snapshot = await getNovaSourceSnapshot(false);
      const db = getDb();
      const rawOverrides = isSupabaseServerConfigured()
        ? await supabaseJson<Array<Record<string, unknown>>>('/rest/v1/admin_tool_overrides?select=*')
        : db.prepare('SELECT * FROM admin_tool_overrides').all() as unknown as Array<Record<string, unknown>>;
      const overrideMap = new Map<string, Record<string, unknown>>();
      for (const row of rawOverrides) {
        const pending = row.pending_patch;
        overrideMap.set(String(row.tool_id), {
          ...row,
          pending_patch: pending && typeof pending !== 'string' ? JSON.stringify(pending) : pending,
        });
      }
      const tools = snapshot.tools.map((tool) => {
        const ov = overrideMap.get(tool.id) as Record<string, unknown> | undefined;
        const pending = ov?.pending_patch
          ? (JSON.parse(String(ov.pending_patch)) as Partial<typeof tool>)
          : {};
        return {
          // Public metadata always wins. Admin edits stay in admin_tool_overrides
          // until they are committed to the public registry through GitHub.
          ...tool,
          status: (ov?.status as string) || 'active',
          visible: ov ? Boolean(ov.is_visible) : tool.visible !== false,
          featured: ov ? Boolean(ov.featured) : Boolean(tool.featured),
          hasPendingOverride: Boolean(ov?.pending_patch),
          pendingPatch: pending,
          implementationStatus: tool.implementation || 'available',
          registryVersion: snapshot.registryVersion,
          lastUpdated: String(tool.updated_at || ov?.updated_at || snapshot.fetchedAt),
        };
      });
      res.json({
        tools, suites: snapshot.suites, sourceSha: snapshot.sourceSha,
        registryVersion: snapshot.registryVersion,
        registryGeneratedAt: snapshot.registryGeneratedAt,
        registryUrl: process.env.NOVA_REGISTRY_URL || 'https://nova-tools-dun.vercel.app/registry/tools.json',
        fetchedAt: snapshot.fetchedAt, githubWriteConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
        error: snapshot.error, persistence: isSupabaseServerConfigured() ? 'supabase' : 'local-preview',
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load persistent tool settings.' });
    }
  });

  admin.post('/tools/sync', async (req: Request, res: Response) => {
    const snapshot = await getNovaSourceSnapshot(true);
    recordAuditLog({
      actorId: req.owner!.email,
      action: 'tools.sync_github',
      targetType: 'tool_registry',
      targetId: `${snapshot.repoOwner}/${snapshot.repoName}`,
      result: snapshot.error ? 'failed' : 'success',
      metadata: { count: snapshot.tools.length, sourceSha: snapshot.sourceSha },
    });
    res.json({
      ok: !snapshot.error,
      count: snapshot.tools.length,
      sourceSha: snapshot.sourceSha,
      fetchedAt: snapshot.fetchedAt,
      error: snapshot.error,
    });
  });

  admin.patch('/tools/:toolId', async (req: Request, res: Response) => {
    try {
      const toolId = cleanStr(req.params.toolId, 100);
      const snapshot = await getNovaSourceSnapshot(false);
      const existing = snapshot.tools.find((tool) => tool.id === toolId);
      if (!existing) { res.status(404).json({ error: `Tool "${toolId}" not found in NOVA Tools registry.` }); return; }

      const name = req.body?.name !== undefined ? cleanStr(req.body.name, 120) : existing.name;
      const slug = req.body?.slug !== undefined ? cleanStr(req.body.slug, 100) : existing.slug;
      const description = req.body?.description !== undefined ? cleanStr(req.body.description, 400) : existing.description;
      const suite = req.body?.suite !== undefined ? cleanStr(req.body.suite, 40) : existing.suite;
      const seoTitle = req.body?.seoTitle !== undefined ? cleanStr(req.body.seoTitle, 160) : existing.seoTitle;
      const seoDescription = req.body?.seoDescription !== undefined ? cleanStr(req.body.seoDescription, 320) : existing.seoDescription;
      const status = cleanStr(req.body?.status, 20) || existing.status || 'active';
      const visible = req.body?.visible !== undefined ? Boolean(req.body.visible) : existing.visible !== false;
      const featured = req.body?.featured !== undefined ? Boolean(req.body.featured) : Boolean(existing.featured);
      if (!name || description.length < 10) { res.status(400).json({ error: 'Tool name and a description of at least 10 characters are required.' }); return; }
      if (!validSlug(slug)) { res.status(400).json({ error: 'Slug must be lowercase alphanumeric with hyphens only.' }); return; }
      if (snapshot.tools.some((tool) => tool.id !== toolId && tool.slug === slug)) { res.status(409).json({ error: `Duplicate slug "${slug}" already exists in the NOVA Tools registry.` }); return; }
      if (!['active', 'disabled', 'archived'].includes(status)) { res.status(400).json({ error: 'Invalid tool status.' }); return; }
      if (!snapshot.suites.some((item) => item.id === suite)) { res.status(400).json({ error: 'Choose a valid suite from the public registry.' }); return; }

      const filePath = 'src/data/adminToolOverrides.json';
      const rawManifest = await fetchRepoRawFile(filePath);
      const manifest = JSON.parse(rawManifest) as {
        schemaVersion?: number;
        overrides?: Record<string, Record<string, unknown>>;
        revisions?: Array<Record<string, unknown>>;
      };
      const overrides = manifest.overrides || {};
      const before = overrides[toolId] || null;
      const after = { name, slug, description, suite, seoTitle, seoDescription, status, visible, featured };
      const now = new Date().toISOString();
      const revision = { id: crypto.randomUUID(), toolId, actor: req.owner!.email, createdAt: now, before, after, action: 'update' };
      const nextManifest = {
        schemaVersion: 1,
        overrides: { ...overrides, [toolId]: after },
        revisions: [...(manifest.revisions || []), revision].slice(-300),
      };
      const githubResult = await commitToNovaGitHub({
        filePath,
        content: JSON.stringify(nextManifest, null, 2) + '\n',
        commitMessage: `admin: publish tool metadata for ${toolId}`,
        actorEmail: req.owner!.email,
        branchName: 'main',
      });
      if (!githubResult.ok) { res.status(githubResult.status).json({ error: githubResult.error, savedLocally: false }); return; }

      const row = { tool_id: toolId, slug, status, is_visible: visible, featured,
        pending_patch: after, last_synced_sha: githubResult.commitSha, updated_by: req.owner!.email, updated_at: now };
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_tool_overrides?on_conflict=tool_id', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify([row]),
        });
      } else {
        getDb().prepare(`INSERT INTO admin_tool_overrides
          (tool_id, slug, status, is_visible, featured, pending_patch, last_synced_sha, updated_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(tool_id) DO UPDATE SET slug=excluded.slug, status=excluded.status,
          is_visible=excluded.is_visible, featured=excluded.featured, pending_patch=excluded.pending_patch,
          last_synced_sha=excluded.last_synced_sha, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
        ).run(toolId, slug, status, visible ? 1 : 0, featured ? 1 : 0, JSON.stringify(after), githubResult.commitSha, req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'tool.publish_update', targetType: 'tool', targetId: toolId,
        result: 'success', metadata: { status, visible, featured, commitSha: githubResult.commitSha } });
      await writeAdminAudit(req.owner!.email, 'tool.publish_update', 'tool', toolId, { status, visible, featured, commitSha: githubResult.commitSha });
      res.json({ ok: true, toolId, updatedAt: now, persisted: isSupabaseServerConfigured(), githubCommit: githubResult,
        note: 'Published to the public source branch. The public site updates after its production build completes.' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to publish tool settings.' });
    }
  });

  admin.get('/tools/:toolId/revisions', async (req: Request, res: Response) => {
    try {
      const toolId = cleanStr(req.params.toolId, 100);
      const manifest = JSON.parse(await fetchRepoRawFile('src/data/adminToolOverrides.json')) as { revisions?: Array<Record<string, unknown>> };
      const revisions = (manifest.revisions || []).filter((item) => item.toolId === toolId).slice().reverse();
      res.json({ revisions });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load tool history.' }); }
  });

  admin.post('/tools/:toolId/rollback/:revisionId', async (req: Request, res: Response) => {
    try {
      const toolId = cleanStr(req.params.toolId, 100);
      const revisionId = cleanStr(req.params.revisionId, 100);
      const manifest = JSON.parse(await fetchRepoRawFile('src/data/adminToolOverrides.json')) as {
        schemaVersion?: number; overrides?: Record<string, Record<string, unknown>>; revisions?: Array<Record<string, unknown>>;
      };
      const revisions = manifest.revisions || [];
      const target = revisions.find((item) => item.id === revisionId && item.toolId === toolId);
      if (!target) { res.status(404).json({ error: 'Revision not found.' }); return; }
      const current = (manifest.overrides || {})[toolId] || null;
      const restore = target.before && typeof target.before === 'object' ? target.before as Record<string, unknown> : null;
      const overrides = { ...(manifest.overrides || {}) };
      if (restore) overrides[toolId] = restore; else delete overrides[toolId];
      const now = new Date().toISOString();
      const next = { schemaVersion: 1, overrides, revisions: [...revisions, {
        id: crypto.randomUUID(), toolId, actor: req.owner!.email, createdAt: now, before: current,
        after: restore, action: 'rollback', restoredRevisionId: revisionId,
      }].slice(-300) };
      const githubResult = await commitToNovaGitHub({
        filePath: 'src/data/adminToolOverrides.json', content: JSON.stringify(next, null, 2) + '\n',
        commitMessage: `admin: rollback tool metadata for ${toolId}`, actorEmail: req.owner!.email, branchName: 'main',
      });
      if (!githubResult.ok) { res.status(githubResult.status).json({ error: githubResult.error }); return; }
      recordAuditLog({ actorId: req.owner!.email, action: 'tool.rollback', targetType: 'tool', targetId: toolId,
        result: 'success', metadata: { revisionId, commitSha: githubResult.commitSha } });
      res.json({ ok: true, toolId, githubCommit: githubResult, restoredRevisionId: revisionId, updatedAt: now });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to roll back tool.' }); }
  });

  admin.get('/categories', async (_req: Request, res: Response) => {
    const snapshot = await getNovaSourceSnapshot(false);
    const db = getDb();
    const stored = db.prepare('SELECT * FROM admin_categories ORDER BY sort_order ASC').all() as unknown as AdminCategoryRecord[];
    const storedMap = new Map(stored.map((c) => [c.id, c]));

    const toolCounts = new Map<string, number>();
    for (const t of snapshot.tools) {
      toolCounts.set(t.suite, (toolCounts.get(t.suite) || 0) + 1);
    }

    const categories: Array<{
      id: string;
      name: string;
      description: string;
      icon: string;
      accentColor: string;
      sortOrder: number;
      visible: boolean;
      toolCount: number;
      isCustom: boolean;
    }> = [];

    snapshot.suites.forEach((s, index) => {
      const ov = storedMap.get(s.id);
      categories.push({
        id: s.id,
        name: ov?.name || s.name,
        description: ov?.description || s.description,
        icon: ov?.icon || s.icon,
        accentColor: ov?.accent_color || s.accentColor,
        sortOrder: ov ? ov.sort_order : index,
        visible: ov ? Boolean(ov.is_visible) : true,
        toolCount: toolCounts.get(s.id) || 0,
        isCustom: false,
      });
      storedMap.delete(s.id);
    });

    for (const custom of storedMap.values()) {
      categories.push({
        id: custom.id,
        name: custom.name,
        description: custom.description,
        icon: custom.icon,
        accentColor: custom.accent_color,
        sortOrder: custom.sort_order,
        visible: Boolean(custom.is_visible),
        toolCount: toolCounts.get(custom.id) || 0,
        isCustom: true,
      });
    }

    categories.sort((a, b) => a.sortOrder - b.sortOrder);
    res.json({ categories });
  });

  admin.post('/categories', (req: Request, res: Response) => {
    const id = cleanStr(req.body?.id, 60).toLowerCase();
    const name = cleanStr(req.body?.name, 100);
    const description = cleanStr(req.body?.description, 300);
    const icon = cleanStr(req.body?.icon, 40) || 'Layers';
    const accentColor = cleanStr(req.body?.accentColor, 20) || '#6366f1';
    const sortOrder = Number(req.body?.sortOrder ?? 99);
    const visible = req.body?.visible !== false;

    if (!validSlug(id) || !name) {
      res.status(400).json({ error: 'Valid lowercase slug ID and category name are required.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM admin_categories WHERE id = ?').get(id);
    if (existing) {
      res.status(409).json({ error: `Category "${id}" already exists.` });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO admin_categories (id, name, description, icon, accent_color, sort_order, is_visible, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, name, description, icon, accentColor, Number.isFinite(sortOrder) ? sortOrder : 99, visible ? 1 : 0, req.owner!.email, now);

    recordAuditLog({
      actorId: req.owner!.email,
      action: 'category.create',
      targetType: 'category',
      targetId: id,
      result: 'success',
    });

    res.status(201).json({ ok: true, id, updatedAt: now });
  });

  admin.patch('/categories/:id', async (req: Request, res: Response) => {
    try {
      const id = cleanStr(req.params.id, 60);
      const name = cleanStr(req.body?.name, 100);
      const description = cleanStr(req.body?.description, 300);
      const icon = cleanStr(req.body?.icon, 40) || 'Layers';
      const accentColor = cleanStr(req.body?.accentColor, 20) || '#6366f1';
      const sortOrder = Number(req.body?.sortOrder ?? 0);
      const visible = req.body?.visible !== false;
      if (!name) { res.status(400).json({ error: 'Category name is required.' }); return; }

      const snapshot = await getNovaSourceSnapshot(false);
      const coreSuite = snapshot.suites.find((suite) => suite.id === id);
      let githubCommit: Awaited<ReturnType<typeof commitToNovaGitHub>> | null = null;
      if (coreSuite) {
        const filePath = 'src/data/adminSuiteOverrides.json';
        const manifest = JSON.parse(await fetchRepoRawFile(filePath)) as {
          schemaVersion?: number; overrides?: Record<string, Record<string, unknown>>; revisions?: Array<Record<string, unknown>>;
        };
        const before = (manifest.overrides || {})[id] || null;
        const after = { name, description, icon, accentColor, order: Number.isFinite(sortOrder) ? sortOrder : 0, visible };
        const now = new Date().toISOString();
        const next = { schemaVersion: 1, overrides: { ...(manifest.overrides || {}), [id]: after },
          revisions: [...(manifest.revisions || []), { id: crypto.randomUUID(), suiteId: id, actor: req.owner!.email,
            createdAt: now, before, after, action: 'update' }].slice(-200) };
        githubCommit = await commitToNovaGitHub({ filePath, content: JSON.stringify(next, null, 2) + '\n',
          commitMessage: `admin: publish suite settings for ${id}`, actorEmail: req.owner!.email, branchName: 'main' });
        if (!githubCommit.ok) { res.status(githubCommit.status).json({ error: githubCommit.error, savedLocally: false }); return; }
      }

      const db = getDb();
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO admin_categories (id, name, description, icon, accent_color, sort_order, is_visible, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description, icon=excluded.icon,
        accent_color=excluded.accent_color, sort_order=excluded.sort_order, is_visible=excluded.is_visible,
        updated_by=excluded.updated_by, updated_at=excluded.updated_at`
      ).run(id, name, description, icon, accentColor, Number.isFinite(sortOrder) ? sortOrder : 0,
        visible ? 1 : 0, req.owner!.email, now);
      recordAuditLog({ actorId: req.owner!.email, action: 'category.update', targetType: 'category', targetId: id,
        result: 'success', metadata: { sortOrder, visible, published: Boolean(githubCommit?.ok) } });
      res.json({ ok: true, id, updatedAt: now, githubCommit, publicSync: Boolean(coreSuite) });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update category.' }); }
  });

  admin.get('/categories/:id/revisions', async (req: Request, res: Response) => {
    try {
      const id = cleanStr(req.params.id, 60);
      const manifest = JSON.parse(await fetchRepoRawFile('src/data/adminSuiteOverrides.json')) as { revisions?: Array<Record<string, unknown>> };
      res.json({ revisions: (manifest.revisions || []).filter((item) => item.suiteId === id).slice().reverse() });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load category history.' }); }
  });

  admin.post('/categories/:id/rollback/:revisionId', async (req: Request, res: Response) => {
    try {
      const id = cleanStr(req.params.id, 60);
      const revisionId = cleanStr(req.params.revisionId, 100);
      const manifest = JSON.parse(await fetchRepoRawFile('src/data/adminSuiteOverrides.json')) as {
        schemaVersion?: number; overrides?: Record<string, Record<string, unknown>>; revisions?: Array<Record<string, unknown>>;
      };
      const revisions = manifest.revisions || [];
      const target = revisions.find((item) => item.id === revisionId && item.suiteId === id);
      if (!target) { res.status(404).json({ error: 'Revision not found.' }); return; }
      const before = (manifest.overrides || {})[id] || null;
      const restored = target.before && typeof target.before === 'object' ? target.before as Record<string, unknown> : null;
      const overrides = { ...(manifest.overrides || {}) };
      if (restored) overrides[id] = restored; else delete overrides[id];
      const now = new Date().toISOString();
      const next = { schemaVersion: 1, overrides, revisions: [...revisions, { id: crypto.randomUUID(), suiteId: id,
        actor: req.owner!.email, createdAt: now, before, after: restored, action: 'rollback', restoredRevisionId: revisionId }].slice(-200) };
      const githubCommit = await commitToNovaGitHub({ filePath: 'src/data/adminSuiteOverrides.json',
        content: JSON.stringify(next, null, 2) + '\n', commitMessage: `admin: rollback suite settings for ${id}`,
        actorEmail: req.owner!.email, branchName: 'main' });
      if (!githubCommit.ok) { res.status(githubCommit.status).json({ error: githubCommit.error }); return; }
      recordAuditLog({ actorId: req.owner!.email, action: 'category.rollback', targetType: 'category', targetId: id,
        result: 'success', metadata: { revisionId, commitSha: githubCommit.commitSha } });
      res.json({ ok: true, id, githubCommit, updatedAt: now });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to restore category.' }); }
  });

  admin.delete('/categories/:id', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 60);
    const snapshot = await getNovaSourceSnapshot(false);
    const assignedCount = snapshot.tools.filter((t) => t.suite === id).length;
    if (assignedCount > 0) {
      res.status(409).json({
        error: `Cannot delete category "${id}" because ${assignedCount} tools are currently assigned to it.`,
      });
      return;
    }
    const db = getDb();
    const info = db.prepare('DELETE FROM admin_categories WHERE id = ?').run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Category override not found or built-in suite cannot be deleted.' });
      return;
    }
    recordAuditLog({
      actorId: req.owner!.email,
      action: 'category.delete',
      targetType: 'category',
      targetId: id,
      result: 'success',
    });
    res.json({ ok: true });
  });

  // 4. Website Analytics (GA4)
  admin.get('/analytics', async (req: Request, res: Response) => {
    const range = cleanStr(req.query.range, 20) || '30d';
    const customStart = cleanStr(req.query.startDate, 20);
    const customEnd = cleanStr(req.query.endDate, 20);
    const { startDate, endDate } = resolveDateRange(range, customStart, customEnd);
    const data = await queryGa4Analytics(startDate, endDate);
    const previousRanges: Record<string, { start: string; end: string }> = {
      today: { start: 'yesterday', end: 'yesterday' },
      '7d': { start: '14daysAgo', end: '8daysAgo' },
      '30d': { start: '60daysAgo', end: '31daysAgo' },
      '90d': { start: '180daysAgo', end: '91daysAgo' },
    };
    const previous = previousRanges[range];
    const previousData = previous
      ? await queryGa4Analytics(previous.start, previous.end)
      : null;
    res.json({
      range, startDate, endDate, ...data,
      previousTotals: previousData?.totals || null,
      comparisonAvailable: Boolean(previousData?.totals && !previousData.error),
    });
  });

  // 4b. Google Search Console reporting
  admin.get('/search-console', async (req: Request, res: Response) => {
    const range = cleanStr(req.query.range, 20) || '30d';
    const days = range === '7d' ? 7 : range === '90d' ? 90 : range === 'today' ? 1 : 30;
    // Search Console data is commonly delayed; end the reporting window three days ago.
    const end = new Date(Date.now() - 3 * 86400_000);
    const start = new Date(end.getTime() - (days - 1) * 86400_000);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    const data = await querySearchConsole(startDate, endDate);
    res.json({ range, startDate, endDate, ...data });
  });

  // 5. Ratings & Feedback Moderation
  admin.get('/ratings', async (req: Request, res: Response) => {
    const force = req.query.refresh === 'true';
    const snapshot = await getNovaSourceSnapshot(false);
    const ratingsData = await fetchLiveToolRatings(snapshot.tools.map((tool) => tool.slug), force);
    const toolBySlug = new Map(snapshot.tools.map((tool) => [tool.slug, tool]));
    const items = ratingsData.ratings.map((rating) => ({
      slug: rating.slug, name: toolBySlug.get(rating.slug)?.name || rating.slug,
      suite: toolBySlug.get(rating.slug)?.suite || 'utility',
      average: rating.average, count: rating.count, fetchedAt: rating.fetchedAt,
    }));
    const moderationLog = isSupabaseServerConfigured()
      ? await supabaseJson<AdminModerationActionRecord[]>('/rest/v1/admin_moderation_actions?select=*&order=created_at.desc&limit=50')
      : getDb().prepare('SELECT * FROM admin_moderation_actions ORDER BY created_at DESC LIMIT 50').all() as unknown as AdminModerationActionRecord[];
    const totalVotes = items.reduce((sum, item) => sum + item.count, 0);
    const weighted = items.reduce((sum, item) => sum + item.average * item.count, 0);
    res.json({
      source: ratingsData.source, error: ratingsData.error,
      overallAverage: totalVotes > 0 ? Number((weighted / totalVotes).toFixed(2)) : 0,
      totalVotes, ratedToolsCount: items.filter((item) => item.count > 0).length,
      totalToolsCount: snapshot.tools.length,
      items: items.sort((a, b) => b.count - a.count || b.average - a.average),
      moderationLog,
    });
  });

  admin.get('/feedback', async (_req: Request, res: Response) => {
    if (!isSupabaseServerConfigured()) {
      res.json({ configured: false, items: [] });
      return;
    }
    try {
      const [toolRows, websiteRows] = await Promise.all([
        supabaseJson<Array<Record<string, unknown>>>('/rest/v1/nova_tool_feedback?select=id,tool_slug,rating,comment,category,status,page_path,device_category,created_at&order=created_at.desc&limit=1000'),
        supabaseJson<Array<Record<string, unknown>>>('/rest/v1/nova_website_feedback?select=id,helpfulness,reason,comment,status,page_path,device_category,created_at&order=created_at.desc&limit=100'),
      ]);
      const items = [
        ...toolRows.map((row) => ({
          id: String(row.id || ''),
          type: 'tool' as const,
          tool_slug: String(row.tool_slug || ''),
          rating: Number(row.rating || 0),
          category: String(row.category || ''),
          comment: String(row.comment || ''),
          status: String(row.status || 'new'),
          page_path: String(row.page_path || ''),
          device_category: String(row.device_category || ''),
          created_at: String(row.created_at || ''),
        })),
        ...websiteRows.map((row) => ({
          id: String(row.id || ''),
          type: 'website' as const,
          tool_slug: '',
          rating: Number(row.helpfulness || 0),
          category: String(row.reason || ''),
          comment: String(row.comment || ''),
          status: String(row.status || 'new'),
          page_path: String(row.page_path || ''),
          device_category: String(row.device_category || ''),
          created_at: String(row.created_at || ''),
        })),
      ].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 100);
      res.json({ configured: true, items });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load submitted feedback.' });
    }
  });

  admin.post('/ratings/moderation', async (req: Request, res: Response) => {
    const toolSlug = cleanStr(req.body?.toolSlug, 100);
    const targetId = cleanStr(req.body?.targetId, 100) || toolSlug;
    const action = cleanStr(req.body?.action, 20) as 'flagged' | 'hidden' | 'restored' | 'reviewed';
    const reason = cleanStr(req.body?.reason, 300);
    if (!validSlug(toolSlug) || !['flagged', 'hidden', 'restored', 'reviewed'].includes(action)) {
      res.status(400).json({ error: 'Valid toolSlug and moderation action are required.' });
      return;
    }
    try {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const row = {
        id, target_type: 'tool_rating', target_id: targetId, tool_slug: toolSlug,
        action, reason, actor_email: req.owner!.email, created_at: now,
      };
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_moderation_actions', {
          method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([row]),
        });
      } else {
        getDb().prepare('INSERT INTO admin_moderation_actions (id, target_type, target_id, tool_slug, action, reason, actor_email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, row.target_type, targetId, toolSlug, action, reason, req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: `ratings.${action}`, targetType: 'tool_rating', targetId: toolSlug, result: 'success', metadata: { reason } });
      await writeAdminAudit(req.owner!.email, `ratings.${action}`, 'tool_rating', toolSlug, { reason });
      res.status(201).json({ ok: true, id, createdAt: now, persisted: isSupabaseServerConfigured() });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save moderation action.' });
    }
  });

  // 6. Contact Inbox
  const readInboxMessage = async (id: string): Promise<AdminContactMessageRecord | undefined> => {
    if (isSupabaseServerConfigured()) {
      const rows = await supabaseJson<AdminContactMessageRecord[]>('/rest/v1/admin_contact_messages?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1');
      return rows[0];
    }
    return getDb().prepare('SELECT * FROM admin_contact_messages WHERE id = ?').get(id) as AdminContactMessageRecord | undefined;
  };

  const parseJsonList = <T,>(value: unknown): T[] => {
    if (Array.isArray(value)) return value as T[];
    if (typeof value === 'string') {
      try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed as T[] : []; }
      catch { return []; }
    }
    return [];
  };

  admin.get('/inbox', async (req: Request, res: Response) => {
    try {
      const statusFilter = cleanStr(req.query.status, 20);
      const categoryFilter = cleanStr(req.query.category, 60).toLowerCase();
      const priorityFilter = cleanStr(req.query.priority, 20);
      const replyFilter = cleanStr(req.query.replied, 20);
      const dateFilter = cleanStr(req.query.date, 20);
      const q = cleanStr(req.query.q, 120).toLowerCase();
      const db = getDb();
      const messages = isSupabaseServerConfigured()
        ? await supabaseJson<AdminContactMessageRecord[]>('/rest/v1/admin_contact_messages?select=*&order=created_at.desc')
        : db.prepare('SELECT * FROM admin_contact_messages ORDER BY created_at DESC').all() as unknown as AdminContactMessageRecord[];
      const replies = isSupabaseServerConfigured()
        ? await supabaseJson<AdminMessageReplyRecord[]>('/rest/v1/admin_message_replies?select=*&order=created_at.asc')
        : db.prepare('SELECT * FROM admin_message_replies ORDER BY created_at ASC').all() as unknown as AdminMessageReplyRecord[];
      const repliesByMessage = new Map<string, AdminMessageReplyRecord[]>();
      for (const reply of replies) {
        const list = repliesByMessage.get(reply.message_id) || [];
        list.push(reply); repliesByMessage.set(reply.message_id, list);
      }
      const normalized = messages.map((message) => ({
        ...message,
        subject: message.subject || '',
        priority: message.priority || 'normal',
        tags: parseJsonList<string>(message.tags),
        internal_notes: parseJsonList(message.internal_notes),
        replies: repliesByMessage.get(message.id) || [],
      }));
      const withCustomerHistory = normalized.map((message) => ({
        ...message,
        customer_history: normalized
          .filter((other) => other.id !== message.id && other.sender_email.toLowerCase() === message.sender_email.toLowerCase())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((other) => ({
            id: other.id, ticket_id: other.ticket_id, subject: other.subject, category: other.category,
            status: other.status, created_at: other.created_at, message: other.message,
          })),
      }));
      const filtered = withCustomerHistory.filter((message) => {
        if (statusFilter && statusFilter !== 'all' && ['unread', 'read', 'archived'].includes(statusFilter) && message.status !== statusFilter) return false;
        if (categoryFilter && message.category.toLowerCase() !== categoryFilter) return false;
        if (priorityFilter && priorityFilter !== 'all' && message.priority !== priorityFilter) return false;
        const hasReply = message.replies.some((reply) => reply.delivery_status === 'sent');
        if (replyFilter === 'replied' && !hasReply) return false;
        if (replyFilter === 'waiting' && hasReply) return false;
        if (dateFilter === 'today' && message.created_at.slice(0, 10) !== new Date().toISOString().slice(0, 10)) return false;
        if (dateFilter === '7d' && new Date(message.created_at).getTime() < Date.now() - 7 * 86400_000) return false;
        if (dateFilter === '30d' && new Date(message.created_at).getTime() < Date.now() - 30 * 86400_000) return false;
        if (!q) return true;
        return [message.sender_email, message.sender_name, message.subject, message.message, message.ticket_id, ...message.tags]
          .some((value) => String(value || '').toLowerCase().includes(q));
      });
      const responseTimes = normalized.filter((message) => message.replied_at)
        .map((message) => Math.max(0, new Date(message.replied_at!).getTime() - new Date(message.created_at).getTime()))
        .filter(Number.isFinite);
      const categoryCounts = normalized.reduce<Record<string, number>>((acc, message) => {
        acc[message.category] = (acc[message.category] || 0) + 1; return acc;
      }, {});
      const dailyActivity = Array.from({ length: 7 }, (_, index) => {
        const date = new Date(); date.setDate(date.getDate() - (6 - index));
        const key = date.toISOString().slice(0, 10);
        return { date: key, count: normalized.filter((message) => message.created_at.slice(0, 10) === key).length };
      });
      res.json({
        resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        messages: filtered,
        stats: {
          total: normalized.length,
          unread: normalized.filter((m) => m.status === 'unread').length,
          urgent: normalized.filter((m) => m.priority === 'urgent' && m.status !== 'archived').length,
          waiting: normalized.filter((m) => !m.replies.some((reply) => reply.delivery_status === 'sent') && m.status !== 'archived').length,
          replied: normalized.filter((m) => m.replies.some((reply) => reply.delivery_status === 'sent')).length,
          averageResponseMs: responseTimes.length ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) : null,
          categories: categoryCounts,
          dailyActivity,
        },
        persistence: isSupabaseServerConfigured() ? 'supabase' : 'local-preview',
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load contact inbox.' });
    }
  });

  admin.get('/inbox/templates', async (_req: Request, res: Response) => {
    try {
      let value: unknown;
      if (isSupabaseServerConfigured()) {
        const rows = await supabaseJson<Array<{ value: unknown }>>('/rest/v1/admin_settings?key=eq.inbox_reply_templates&select=value&limit=1');
        value = rows[0]?.value;
      } else {
        const row = getDb().prepare('SELECT * FROM admin_settings WHERE key = ?').get('inbox_reply_templates') as AdminSettingRecord | undefined;
        value = row?.value;
      }
      const parsed = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return []; } })() : value;
      res.json({ templates: Array.isArray(parsed) ? parsed : [] });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load reply templates.' });
    }
  });

  admin.put('/inbox/templates', async (req: Request, res: Response) => {
    const incoming = Array.isArray(req.body?.templates) ? req.body.templates.slice(0, 30) : null;
    if (!incoming) { res.status(400).json({ error: 'Templates must be an array.' }); return; }
    const templates = incoming.map((item: Record<string, unknown>) => ({
      id: cleanStr(item.id, 80) || crypto.randomUUID(),
      name: cleanStr(item.name, 80),
      category: cleanStr(item.category, 60) || 'General',
      subject: cleanStr(item.subject, 180),
      body: cleanStr(item.body, 3000),
    })).filter((item: { name: string; subject: string; body: string }) => item.name && item.subject && item.body.length >= 5);
    const now = new Date().toISOString();
    try {
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_settings?on_conflict=key', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify([{ key: 'inbox_reply_templates', value: templates, is_public: false, updated_by: req.owner!.email, updated_at: now }]),
        });
      } else {
        getDb().prepare('INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, is_public=excluded.is_public, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
          .run('inbox_reply_templates', JSON.stringify(templates), 0, req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'inbox.templates_update', targetType: 'inbox_templates', targetId: 'reply_templates', result: 'success', metadata: { count: templates.length } });
      res.json({ ok: true, templates });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save reply templates.' });
    }
  });

  admin.post('/inbox', async (req: Request, res: Response) => {
    const category = cleanStr(req.body?.category, 60) || 'General';
    const subject = cleanStr(req.body?.subject, 180);
    const priority = cleanStr(req.body?.priority, 20) || 'normal';
    const tags = Array.isArray(req.body?.tags) ? req.body.tags.map((tag: unknown) => cleanStr(tag, 32)).filter(Boolean).slice(0, 10) : [];
    const senderName = cleanStr(req.body?.senderName, 100);
    const senderEmail = cleanStr(req.body?.senderEmail, 200).toLowerCase();
    const message = cleanStr(req.body?.message, 5000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(senderEmail) || message.length < 10) {
      res.status(400).json({ error: 'Valid sender email and message (min 10 characters) are required.' }); return;
    }
    if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
      res.status(400).json({ error: 'Priority must be low, normal, high, or urgent.' }); return;
    }
    try {
      const id = crypto.randomUUID();
      const ticketId = 'NOVA-' + id.slice(0, 8).toUpperCase();
      const now = new Date().toISOString();
      const row = { id, ticket_id: ticketId, category, subject, priority, tags, internal_notes: [], sender_name: senderName, sender_email: senderEmail, message, status: 'unread', delivery_status: 'logged_in_admin', created_at: now };
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_contact_messages', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([row]) });
      } else {
        getDb().prepare('INSERT INTO admin_contact_messages (id, ticket_id, category, sender_name, sender_email, message, subject, priority, tags, internal_notes, status, delivery_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, ticketId, category, senderName, senderEmail, message, subject, priority, JSON.stringify(tags), JSON.stringify([]), 'unread', 'logged_in_admin', now);
      }
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_notifications', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([{ id: crypto.randomUUID(), title: 'Inbox Message Logged (' + ticketId + ')', message: (senderName || senderEmail) + ' — ' + category, severity: 'info', related_type: 'inbox', related_id: id, status: 'unread', created_at: now }]) });
      } else {
        createNotification({ title: 'Inbox Message Logged (' + ticketId + ')', message: (senderName || senderEmail) + ' — ' + category, severity: 'info', relatedType: 'inbox', relatedId: id });
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'inbox.create', targetType: 'contact_message', targetId: ticketId, result: 'success' });
      await writeAdminAudit(req.owner!.email, 'inbox.create', 'contact_message', ticketId);
      res.status(201).json({ ok: true, id, ticketId, createdAt: now });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save contact message.' });
    }
  });

  admin.patch('/inbox/:id', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    try {
      const existing = await readInboxMessage(id);
      if (!existing) { res.status(404).json({ error: 'Message not found.' }); return; }
      const status = req.body?.status !== undefined ? cleanStr(req.body.status, 20) : existing.status;
      const priority = req.body?.priority !== undefined ? cleanStr(req.body.priority, 20) : (existing.priority || 'normal');
      const subject = req.body?.subject !== undefined ? cleanStr(req.body.subject, 180) : (existing.subject || '');
      const tags = req.body?.tags !== undefined
        ? (Array.isArray(req.body.tags) ? req.body.tags.map((tag: unknown) => cleanStr(tag, 32)).filter(Boolean).slice(0, 10) : null)
        : parseJsonList<string>(existing.tags);
      if (!['unread', 'read', 'archived'].includes(status)) { res.status(400).json({ error: 'Invalid message status.' }); return; }
      if (!['low', 'normal', 'high', 'urgent'].includes(priority)) { res.status(400).json({ error: 'Invalid priority.' }); return; }
      if (!tags) { res.status(400).json({ error: 'Tags must be an array.' }); return; }
      if (isSupabaseServerConfigured()) {
        const updatePayload: Record<string, unknown> = { status, subject, priority, tags };
        if (req.body?.status !== undefined) {
          updatePayload.workflow_stage = status === 'archived' ? 'resolved' : status === 'read' ? 'in_progress' : 'new';
          updatePayload.resolved_at = status === 'archived' ? new Date().toISOString() : null;
        }
        await supabaseJson('/rest/v1/admin_contact_messages?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(updatePayload),
        });
      } else {
        const info = getDb().prepare('UPDATE admin_contact_messages SET status = ?, subject = ?, priority = ?, tags = ? WHERE id = ?')
          .run(status, subject, priority, JSON.stringify(tags), id);
        if (info.changes === 0) { res.status(404).json({ error: 'Message not found.' }); return; }
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'inbox.update', targetType: 'contact_message', targetId: id, result: 'success', metadata: { status, priority, tagsCount: tags.length } });
      await writeAdminAudit(req.owner!.email, 'inbox.update', 'contact_message', id, { status, priority, tagsCount: tags.length });
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update message.' });
    }
  });

  admin.post('/inbox/:id/notes', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const noteText = cleanStr(req.body?.note, 2000);
    if (noteText.length < 2) { res.status(400).json({ error: 'Internal note must contain at least 2 characters.' }); return; }
    try {
      const existing = await readInboxMessage(id);
      if (!existing) { res.status(404).json({ error: 'Message not found.' }); return; }
      const notes = parseJsonList<{ id: string; note: string; author: string; created_at: string }>(existing.internal_notes);
      const note = { id: crypto.randomUUID(), note: noteText, author: req.owner!.email, created_at: new Date().toISOString() };
      notes.push(note);
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_contact_messages?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ internal_notes: notes }),
        });
      } else {
        getDb().prepare('UPDATE admin_contact_messages SET internal_notes = ? WHERE id = ?').run(JSON.stringify(notes), id);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'inbox.note_add', targetType: 'contact_message', targetId: id, result: 'success' });
      res.status(201).json({ ok: true, note });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save internal note.' });
    }
  });

  admin.post('/inbox/bulk', async (req: Request, res: Response) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100) : [];
    const action = cleanStr(req.body?.action, 20);
    if (!ids.length || !['read', 'unread', 'archived', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Select messages and choose read, unread, archived, or delete.' }); return;
    }
    try {
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_contact_messages?id=in.(' + ids.join(',') + ')', action === 'delete'
          ? { method: 'DELETE', headers: { Prefer: 'return=minimal' } }
          : {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({
                status: action,
                workflow_stage: action === 'archived' ? 'resolved' : action === 'read' ? 'in_progress' : 'new',
                resolved_at: action === 'archived' ? new Date().toISOString() : null,
              }),
            });
      } else {
        const db = getDb();
        if (action === 'delete') {
          const remove = db.prepare('DELETE FROM admin_contact_messages WHERE id = ?');
          for (const id of ids) remove.run(id);
        } else {
          const update = db.prepare('UPDATE admin_contact_messages SET status = ? WHERE id = ?');
          for (const id of ids) update.run(action, id);
        }
      }
      recordAuditLog({
        actorId: req.owner!.email,
        action: action === 'delete' ? 'inbox.bulk_delete' : 'inbox.bulk_' + action,
        targetType: 'contact_message',
        targetId: 'bulk',
        result: 'success',
        metadata: { count: ids.length },
      });
      await writeAdminAudit(req.owner!.email, action === 'delete' ? 'inbox.bulk_delete' : 'inbox.bulk_' + action, 'contact_message', 'bulk', { count: ids.length });
      res.json(action === 'delete' ? { ok: true, deleted: ids.length } : { ok: true, updated: ids.length });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update selected messages.' });
    }
  });

  admin.post('/inbox/:id/reply', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const subject = cleanStr(req.body?.subject, 200);
    const body = cleanStr(req.body?.body, 5000);
    if (!subject || body.length < 5) {
      res.status(400).json({ error: 'Reply subject and body (min 5 characters) are required.' }); return;
    }
    try {
      const msg = await readInboxMessage(id);
      if (!msg) { res.status(404).json({ error: 'Contact message not found.' }); return; }
      const sendResult = await sendResendEmail({ to: msg.sender_email, subject, text: body });
      const replyId = crypto.randomUUID();
      const now = new Date().toISOString();
      const deliveryStatus = sendResult.ok ? 'sent' : 'failed';
      const replyRow = {
        id: replyId, message_id: id, subject, body, sent_by: req.owner!.email, provider: 'resend',
        provider_message_id: sendResult.ok ? sendResult.messageId : null,
        delivery_status: deliveryStatus, error_detail: sendResult.ok ? null : sendResult.error, created_at: now,
      };
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_message_replies', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify([replyRow]) });
        if (sendResult.ok) {
          await supabaseJson('/rest/v1/admin_contact_messages?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'read', replied_at: now, workflow_stage: 'in_progress', resolved_at: null }),
          });
        }
      } else {
        getDb().prepare('INSERT INTO admin_message_replies (id, message_id, subject, body, sent_by, provider, provider_message_id, delivery_status, error_detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(replyId, id, subject, body, req.owner!.email, 'resend', replyRow.provider_message_id, deliveryStatus, replyRow.error_detail, now);
        if (sendResult.ok) getDb().prepare('UPDATE admin_contact_messages SET status = ?, replied_at = ? WHERE id = ?').run('read', now, id);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'inbox.reply', targetType: 'contact_message', targetId: msg.ticket_id, result: sendResult.ok ? 'success' : 'failed', metadata: { deliveryStatus } });
      if (sendResult.ok) await writeAdminAudit(req.owner!.email, 'inbox.reply', 'contact_message', msg.ticket_id, { deliveryStatus });
      if (!sendResult.ok) {
        res.status(sendResult.status).json({ error: sendResult.error, replyRecorded: true, deliveryStatus }); return;
      }
      res.status(201).json({ ok: true, replyId, providerMessageId: sendResult.messageId, deliveryStatus: 'sent' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to send or record reply.' });
    }
  });

  // Rehydrate published CMS entries before mutations. Vercel serverless instances
  // may have separate temporary SQLite files, so a GET and a later DELETE/POST
  // can reach different instances. The public CMS index is the durable source.
  const importPublicCmsContent = async (db: ReturnType<typeof getDb>) => {
    const publicIndex = JSON.parse(await fetchRepoRawFile('public/cms/index.json')) as unknown;
    if (!Array.isArray(publicIndex)) throw new Error('Public CMS index is not a JSON array.');
    const now = new Date().toISOString();
    for (const raw of publicIndex) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as Record<string, unknown>;
      const title = cleanStr(entry.title, 180);
      const slug = cleanStr(entry.slug, 100);
      const contentType = cleanStr(entry.type, 30) as AdminContentRecord['content_type'];
      if (!title || !validSlug(slug) || !['announcement', 'changelog', 'page', 'guide'].includes(contentType)) continue;
      if (db.prepare('SELECT id FROM admin_content WHERE slug = ?').get(slug)) continue;
      const id = cleanStr(entry.id, 100) || crypto.randomUUID();
      const body = cleanStr(entry.body, 20000);
      const excerpt = cleanStr(entry.excerpt, 300);
      const publishedAt = typeof entry.publishedAt === 'string' && !Number.isNaN(Date.parse(entry.publishedAt))
        ? new Date(entry.publishedAt).toISOString() : now;
      const author = cleanStr(entry.author, 200) || 'Developer';
      const featured = entry.featured !== false;
      const status = entry.status === 'unpublished' ? 'unpublished' : 'published';
      db.prepare(
        'INSERT INTO admin_content (id, title, slug, content_type, body, excerpt, status, featured, author, published_commit_sha, created_at, updated_at, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, title, slug, contentType, body, excerpt, status, featured ? 1 : 0, author, null, publishedAt, now, publishedAt);
      db.prepare(
        'INSERT INTO admin_content_revisions (id, content_id, revision_number, title, body, status, editor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), id, 1, title, body, status, 'public-cms-import', publishedAt);
    }
  };

  // 7. Content Management System (CMS)
  admin.get('/content', async (_req: Request, res: Response) => {
    const db = getDb();
    let importedCount = 0;
    let importWarning: string | null = null;

    // Public CMS is the durable source for published/unpublished legacy entries.
    try {
      await importPublicCmsContent(db);
    } catch (err) {
      importWarning = err instanceof Error ? err.message : 'Unable to import existing public CMS entries.';
    }

    const items = db.prepare('SELECT * FROM admin_content ORDER BY updated_at DESC').all() as unknown as AdminContentRecord[];
    const revisions = db
      .prepare('SELECT * FROM admin_content_revisions ORDER BY revision_number DESC')
      .all() as unknown as AdminContentRevisionRecord[];

    const revMap = new Map<string, AdminContentRevisionRecord[]>();
    for (const revision of revisions) {
      const list = revMap.get(revision.content_id) || [];
      list.push(revision);
      revMap.set(revision.content_id, list);
    }

    res.json({
      githubWriteConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      importedCount,
      importWarning,
      items: items.map((item) => ({
        ...item,
        featured: Boolean(item.featured),
        revisions: revMap.get(item.id) || [],
      })),
    });
  });

  admin.post('/content', (req: Request, res: Response) => {
    const title = cleanStr(req.body?.title, 180);
    const slug = cleanStr(req.body?.slug, 100);
    const contentType = (cleanStr(req.body?.contentType, 30) || 'announcement') as AdminContentRecord['content_type'];
    const body = cleanStr(req.body?.body, 20000);
    const excerpt = cleanStr(req.body?.excerpt, 300);
    const featured = Boolean(req.body?.featured);

    if (!title || !validSlug(slug) || !['announcement', 'changelog', 'page', 'guide'].includes(contentType)) {
      res.status(400).json({ error: 'Valid title, lowercase slug, and contentType are required.' });
      return;
    }

    const db = getDb();
    if (db.prepare('SELECT id FROM admin_content WHERE slug = ?').get(slug)) {
      res.status(409).json({ error: `Content slug "${slug}" already exists.` });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO admin_content (id, title, slug, content_type, body, excerpt, status, featured, author, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, title, slug, contentType, body, excerpt, 'draft', featured ? 1 : 0, req.owner!.email, now, now);

    db.prepare(
      'INSERT INTO admin_content_revisions (id, content_id, revision_number, title, body, status, editor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), id, 1, title, body, 'draft', req.owner!.email, now);

    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.create_draft',
      targetType: 'content',
      targetId: slug,
      result: 'success',
    });

    res.status(201).json({ ok: true, id, slug, status: 'draft', createdAt: now });
  });

  admin.patch('/content/:id', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const db = getDb();
    await importPublicCmsContent(db);
    const existing = db.prepare('SELECT * FROM admin_content WHERE id = ?').get(id) as AdminContentRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Content item not found.' });
      return;
    }

    const title = req.body?.title !== undefined ? cleanStr(req.body.title, 180) : existing.title;
    const slug = req.body?.slug !== undefined ? cleanStr(req.body.slug, 100) : existing.slug;
    const body = req.body?.body !== undefined ? cleanStr(req.body.body, 20000) : existing.body;
    const excerpt = req.body?.excerpt !== undefined ? cleanStr(req.body.excerpt, 300) : existing.excerpt;
    const featured = req.body?.featured !== undefined ? Boolean(req.body.featured) : Boolean(existing.featured);

    if (!title || !validSlug(slug)) {
      res.status(400).json({ error: 'Valid title and slug are required.' });
      return;
    }
    if (db.prepare('SELECT id FROM admin_content WHERE slug = ? AND id != ?').get(slug, id)) {
      res.status(409).json({ error: `Slug "${slug}" is already used by another content item.` });
      return;
    }

    const now = new Date().toISOString();
    const lastRev = db
      .prepare('SELECT MAX(revision_number) as maxRev FROM admin_content_revisions WHERE content_id = ?')
      .get(id) as { maxRev: number | null };
    const nextRev = (lastRev?.maxRev || 0) + 1;

    db.prepare(
      'UPDATE admin_content SET title = ?, slug = ?, body = ?, excerpt = ?, featured = ?, updated_at = ? WHERE id = ?'
    ).run(title, slug, body, excerpt, featured ? 1 : 0, now, id);

    db.prepare(
      'INSERT INTO admin_content_revisions (id, content_id, revision_number, title, body, status, editor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), id, nextRev, title, body, existing.status, req.owner!.email, now);

    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.update_draft',
      targetType: 'content',
      targetId: slug,
      result: 'success',
      metadata: { revision: nextRev },
    });

    res.json({ ok: true, id, revision: nextRev, updatedAt: now });
  });

  admin.post('/content/:id/publish', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const db = getDb();
    await importPublicCmsContent(db);
    const existing = db.prepare('SELECT * FROM admin_content WHERE id = ?').get(id) as AdminContentRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Content item not found.' });
      return;
    }

    const now = new Date().toISOString();
    const entry = {
      id: existing.id,
      title: existing.title,
      slug: existing.slug,
      type: existing.content_type,
      excerpt: existing.excerpt,
      body: existing.body,
      featured: Boolean(existing.featured),
      author: existing.author,
      publishedAt: now,
    };

    const gh = await syncCmsPublicationOnNovaGitHub({ entry, actorEmail: req.owner!.email });
    if (!gh.ok) {
      createNotification({
        title: `CMS Publish Failed: ${existing.slug}`,
        message: gh.error,
        severity: 'error',
        relatedType: 'cms',
        relatedId: id,
      });
      res.status(gh.status).json({ error: gh.error, published: false });
      return;
    }

    db.prepare('UPDATE admin_content SET status = ?, published_at = ?, updated_at = ?, published_commit_sha = ? WHERE id = ?').run(
      'published', now, now, gh.commitSha, id
    );

    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.publish',
      targetType: 'content',
      targetId: existing.slug,
      result: 'success',
      metadata: { commitSha: gh.commitSha, branch: gh.branch },
    });

    res.json({
      ok: true,
      published: true,
      commitSha: gh.commitSha,
      commitUrl: gh.commitUrl,
      branch: gh.branch,
      deploymentRequired: gh.deploymentRequired,
      itemCount: gh.itemCount,
    });
  });

  admin.post('/content/:id/unpublish', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const db = getDb();
    await importPublicCmsContent(db);
    const existing = db.prepare('SELECT * FROM admin_content WHERE id = ?').get(id) as AdminContentRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Content item not found.' });
      return;
    }

    const gh = await syncCmsPublicationOnNovaGitHub({
      slug: existing.slug,
      actorEmail: req.owner!.email,
      unpublish: true,
    });
    if (!gh.ok) {
      createNotification({
        title: `CMS Unpublish Failed: ${existing.slug}`,
        message: gh.error,
        severity: 'error',
        relatedType: 'cms',
        relatedId: id,
      });
      res.status(gh.status).json({ error: gh.error, unpublished: false });
      return;
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE admin_content SET status = 'unpublished', updated_at = ? WHERE id = ?").run(now, id);
    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.unpublish',
      targetType: 'content',
      targetId: existing.slug,
      result: 'success',
      metadata: { commitSha: gh.commitSha, branch: gh.branch },
    });
    res.json({
      ok: true,
      status: 'unpublished',
      updatedAt: now,
      commitSha: gh.commitSha,
      branch: gh.branch,
      deploymentRequired: gh.deploymentRequired,
      itemCount: gh.itemCount,
    });
  });

  admin.delete('/content/:id', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const db = getDb();
    await importPublicCmsContent(db);
    const existing = db.prepare('SELECT * FROM admin_content WHERE id = ?').get(id) as AdminContentRecord | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Content item not found.' });
      return;
    }

    if (existing.status !== 'draft') {
      const gh = await syncCmsPublicationOnNovaGitHub({
        slug: existing.slug,
        actorEmail: req.owner!.email,
        remove: true,
      });
      if (!gh.ok) {
        res.status(gh.status).json({ error: gh.error, deleted: false });
        return;
      }
    }

    db.prepare('DELETE FROM admin_content_revisions WHERE content_id = ?').run(id);
    db.prepare('DELETE FROM admin_content WHERE id = ?').run(id);
    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.delete',
      targetType: 'content',
      targetId: existing.slug,
      result: 'success',
      metadata: { wasPublished: existing.status === 'published' },
    });
    res.json({ ok: true, deleted: true, slug: existing.slug });
  });

  admin.post('/content/:id/rollback', (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const revisionId = cleanStr(req.body?.revisionId, 100);
    const db = getDb();
    const rev = db
      .prepare('SELECT * FROM admin_content_revisions WHERE id = ? AND content_id = ?')
      .get(revisionId, id) as AdminContentRevisionRecord | undefined;
    if (!rev) {
      res.status(404).json({ error: 'Target revision not found.' });
      return;
    }
    const now = new Date().toISOString();
    const lastRev = db
      .prepare('SELECT MAX(revision_number) as maxRev FROM admin_content_revisions WHERE content_id = ?')
      .get(id) as { maxRev: number | null };
    const nextRev = (lastRev?.maxRev || 0) + 1;

    db.prepare('UPDATE admin_content SET title = ?, body = ?, updated_at = ? WHERE id = ?').run(rev.title, rev.body, now, id);
    db.prepare(
      'INSERT INTO admin_content_revisions (id, content_id, revision_number, title, body, status, editor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), id, nextRev, rev.title, rev.body, 'draft', req.owner!.email, now);

    recordAuditLog({
      actorId: req.owner!.email,
      action: 'cms.rollback',
      targetType: 'content',
      targetId: id,
      result: 'success',
      metadata: { restoredRevision: rev.revision_number, newRevision: nextRev },
    });

    res.json({ ok: true, restoredRevision: rev.revision_number, newRevision: nextRev });
  });

  // 8. SEO Control Center & Search Console
  admin.get('/seo', async (req: Request, res: Response) => {
    const range = cleanStr(req.query.range, 20) || '30d';
    const { startDate, endDate } = resolveDateRange(
      range,
      cleanStr(req.query.startDate, 10),
      cleanStr(req.query.endDate, 10),
    );
    const toIsoDate = (value: string): string => {
      if (value === 'today') return new Date().toISOString().slice(0, 10);
      const relative = /^(\d+)daysAgo$/.exec(value);
      if (relative) return new Date(Date.now() - Number(relative[1]) * 86400_000).toISOString().slice(0, 10);
      return value;
    };
    const searchStartDate = toIsoDate(startDate);
    const searchEndDate = toIsoDate(endDate);
    const isValidDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(value + 'T00:00:00.000Z');
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!isValidDate(searchStartDate) || !isValidDate(searchEndDate) || searchStartDate > searchEndDate) {
      res.status(400).json({ error: 'Invalid SEO reporting date range.' });
      return;
    }
    const snapshot = await getNovaSourceSnapshot(false);

    const titleCount = new Map<string, string[]>();
    const missingDescriptions: string[] = [];
    const pageReports = snapshot.tools.map((tool) => {
      const effectiveTitle = tool.seoTitle || `${tool.name} | NOVA Tools`;
      const effectiveDesc = tool.seoDescription || tool.description;
      const key = effectiveTitle.toLowerCase();
      const arr = titleCount.get(key) || [];
      arr.push(tool.slug);
      titleCount.set(key, arr);
      if (!effectiveDesc || effectiveDesc.length < 30) {
        missingDescriptions.push(tool.slug);
      }
      const inSitemap = snapshot.sitemapUrls.includes(`${snapshot.publicUrl}/tools/${tool.slug}`);
      return {
        slug: tool.slug,
        name: tool.name,
        url: `${snapshot.publicUrl}/tools/${tool.slug}`,
        seoTitle: effectiveTitle,
        seoDescription: effectiveDesc,
        inSitemap,
        titleLength: effectiveTitle.length,
        descriptionLength: effectiveDesc.length,
        hasFaqs: tool.faqsCount > 0,
      };
    });

    const guideReports = snapshot.guides.map((guide) => {
      const matchingUrl = snapshot.sitemapUrls.find((url) => {
        try { return new URL(url).pathname.replace(/\/$/, '').split('/').includes(guide.slug); }
        catch { return false; }
      }) || null;
      return {
        slug: guide.slug,
        title: guide.title,
        description: guide.description,
        category: guide.category,
        readTime: guide.readTime,
        url: matchingUrl,
        inSitemap: Boolean(matchingUrl),
      };
    });

    const duplicateTitles = [...titleCount.entries()]
      .filter(([, slugs]) => slugs.length > 1)
      .map(([title, slugs]) => ({ title, slugs }));

    const searchConsole = await querySearchConsole(searchStartDate, searchEndDate);

    res.json({
      publicUrl: snapshot.publicUrl,
      sitemapCount: snapshot.sitemapUrls.length,
      robotsTxt: snapshot.robotsTxt,
      duplicateTitles,
      missingDescriptions,
      structuredDataDetected: snapshot.indexHtml.includes('application/ld+json'),
      canonicalTagDetected: snapshot.indexHtml.includes('rel="canonical"'),
      openGraphDetected: snapshot.indexHtml.includes('property="og:title"'),
      pageReports,
      guideReports,
      searchConsole,
      range: { startDate: searchStartDate, endDate: searchEndDate },
      snapshotFetchedAt: snapshot.fetchedAt,
      sourceSha: snapshot.sourceSha,
      rangeEnd: searchEndDate,
    });
  });

  // SEO Monitoring 3.0: page-level issue inventory built from live registry, sitemap and Search Console signals.
  admin.get('/seo/monitoring', async (_req: Request, res: Response) => {
    try {
      const snapshot = await getNovaSourceSnapshot(false);
      const issues: Array<{
        id: string; url: string; page: string; severity: 'critical' | 'warning' | 'info';
        category: string; issue: string; why: string; recommendation: string; source: string;
      }> = [];
      const add = (item: typeof issues[number]) => issues.push(item);
      const titleGroups = new Map<string, Array<{ slug: string; name: string; url: string }>>();
      for (const tool of snapshot.tools) {
        const url = `${snapshot.publicUrl}/tools/${tool.slug}`;
        const title = (tool.seoTitle || '').trim();
        const description = (tool.seoDescription || '').trim();
        const effectiveTitle = title || `${tool.name} | NOVA Tools`;
        const group = titleGroups.get(effectiveTitle.toLowerCase()) || [];
        group.push({ slug: tool.slug, name: tool.name, url });
        titleGroups.set(effectiveTitle.toLowerCase(), group);
        if (!title) add({ id: `${tool.slug}:missing-title`, url, page: tool.name, severity: 'warning', category: 'Metadata', issue: 'SEO title is not explicitly configured', why: 'The page falls back to a generated title, which may be less descriptive or distinctive.', recommendation: 'Add a unique, page-specific seoTitle in the public tool registry.', source: 'Tool registry' });
        if (!description) add({ id: `${tool.slug}:missing-description`, url, page: tool.name, severity: 'warning', category: 'Metadata', issue: 'SEO description is not explicitly configured', why: 'The page may rely on a generic description or search-engine-selected snippet.', recommendation: 'Write a concise, unique description that accurately explains this tool.', source: 'Tool registry' });
        else if (description.length < 60) add({ id: `${tool.slug}:short-description`, url, page: tool.name, severity: 'info', category: 'Metadata', issue: `SEO description is short (${description.length} characters)`, why: 'Very short descriptions may not communicate enough context in search results.', recommendation: 'Review whether the description can explain the tool and its main use more clearly; do not pad it unnecessarily.', source: 'Tool registry' });
        if (title && (title.length < 20 || title.length > 65)) add({ id: `${tool.slug}:title-length`, url, page: tool.name, severity: 'info', category: 'Metadata', issue: `SEO title length is ${title.length} characters`, why: 'Titles that are unusually short or long deserve a relevance and readability review.', recommendation: 'Review title clarity and uniqueness; treat character length as a guideline, not a ranking rule.', source: 'Tool registry' });
        if (!snapshot.sitemapUrls.includes(url)) add({ id: `${tool.slug}:sitemap`, url, page: tool.name, severity: 'warning', category: 'Discovery', issue: 'Tool URL not found in sitemap', why: 'The route may be harder for crawlers to discover through the submitted sitemap.', recommendation: 'Verify the route is intended to be indexable, then regenerate and deploy sitemap.xml.', source: 'Live sitemap' });
      }
      for (const [, pages] of titleGroups) {
        if (pages.length > 1) for (const page of pages) add({ id: `${page.slug}:duplicate-title`, url: page.url, page: page.name, severity: 'warning', category: 'Metadata', issue: 'SEO title is duplicated across tool pages', why: `The same effective title is used by ${pages.length} tool pages, reducing page distinction.`, recommendation: 'Give this page a unique title that describes its specific function.', source: 'Tool registry' });
      }
      for (const guide of snapshot.guides) {
        const matching = snapshot.sitemapUrls.some((url) => { try { return new URL(url).pathname.replace(/\/$/, '').split('/').includes(guide.slug); } catch { return false; } });
        if (!matching) add({ id: `guide:${guide.slug}:sitemap`, url: `${snapshot.publicUrl}/guides/${guide.slug}`, page: guide.title, severity: 'warning', category: 'Discovery', issue: 'Guide URL not found in sitemap', why: 'The guide registry entry did not match a URL in the live sitemap.', recommendation: 'Confirm the guide route and sitemap generator use the same slug and canonical URL.', source: 'Guide registry + live sitemap' });
      }
      const search = await querySearchConsole(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10), new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)).catch(() => null);
      const searchPages = search && 'pages' in search ? search.pages || [] : [];
      for (const row of searchPages) {
        const url = row.page;
        if (row.impressions >= 10 && row.ctr < 0.02) add({ id: `gsc:${url}:low-ctr`, url, page: url.replace(snapshot.publicUrl, '') || url, severity: 'info', category: 'Performance', issue: `Low click-through rate: ${(row.ctr * 100).toFixed(2)}%`, why: `${row.impressions} impressions generated ${row.clicks} clicks in the available Search Console period.`, recommendation: 'Review query intent, title clarity and snippet relevance. Compare changes over a longer period before drawing conclusions.', source: 'Google Search Console (30-day window, excluding latest 3 days)' });
        if (row.impressions >= 5 && row.position >= 11 && row.position <= 30) add({ id: `gsc:${url}:ranking`, url, page: url.replace(snapshot.publicUrl, '') || url, severity: 'info', category: 'Performance', issue: `Average position ${row.position.toFixed(1)}`, why: `${row.impressions} impressions show this page is appearing around page two or three for some queries.`, recommendation: 'Review the queries bringing impressions and improve usefulness, internal links and topical coverage where appropriate.', source: 'Google Search Console (30-day window, excluding latest 3 days)' });
      }
      const order = { critical: 0, warning: 1, info: 2 };
      issues.sort((a, b) => order[a.severity] - order[b.severity] || a.page.localeCompare(b.page));
      res.json({
        auditedAt: new Date().toISOString(), publicUrl: snapshot.publicUrl,
        sourceFetchedAt: snapshot.fetchedAt, sourceSha: snapshot.sourceSha,
        summary: { total: issues.length, critical: issues.filter(x => x.severity === 'critical').length, warning: issues.filter(x => x.severity === 'warning').length, info: issues.filter(x => x.severity === 'info').length, pagesScanned: snapshot.tools.length + snapshot.guides.length },
        issues,
        limitations: ['Search Console performance signals are opportunities for review, not proof of a technical failure.', 'Indexing status is only confirmed by an explicit URL Inspection API request.', 'This scan checks registry metadata and sitemap membership; it does not claim to crawl every page HTML response.'],
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'SEO monitoring scan failed.' });
    }
  });

  // SEO Monitoring 4.0: bounded live HTTP checks for the first 20 sitemap URLs.
  admin.get('/seo/monitoring/http-check', async (_req: Request, res: Response) => {
    try {
      const snapshot = await getNovaSourceSnapshot(false);
      const origin = new URL(snapshot.publicUrl).origin;
      const urls = [...new Set(snapshot.sitemapUrls)].filter((value) => {
        try { return new URL(value).origin === origin && new URL(value).protocol === 'https:'; }
        catch { return false; }
      }).slice(0, 20);
      const results = await Promise.all(urls.map(async (url) => {
        const started = Date.now();
        try {
          const response = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(4500),
            headers: { 'User-Agent': 'NOVA-SEO-Monitor/4.0' },
          });
          const finalUrl = response.url;
          const redirectedOffsite = Boolean(finalUrl && new URL(finalUrl).origin !== origin);
          return {
            url,
            status: response.status,
            ok: response.ok && !redirectedOffsite,
            durationMs: Date.now() - started,
            finalUrl: finalUrl || url,
            issue: redirectedOffsite ? 'Redirected outside the NOVA website' : response.ok ? null : `HTTP ${response.status} ${response.statusText}`,
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Request failed';
          return { url, status: null, ok: false, durationMs: Date.now() - started, finalUrl: url, issue: /timeout|abort/i.test(message) ? 'Request timed out after 4.5 seconds' : message.slice(0, 180) };
        }
      }));
      const failed = results.filter((item) => !item.ok);
      res.json({
        checkedAt: new Date().toISOString(),
        checked: results.length,
        failed: failed.length,
        passed: results.length - failed.length,
        results,
        limitations: ['This is a bounded live HTTP sample of up to 20 sitemap URLs, not a complete crawl of every page.', 'A successful HTTP response does not prove that Google has indexed the page or that client-rendered content is correct.', 'Checks use GET requests and follow redirects; external-host redirects are reported as failures.'],
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Live HTTP checks failed.' });
    }
  });

  // SEO Monitoring 5.0: inspect rendered HTML metadata for a bounded same-origin sample.
  admin.get('/seo/monitoring/technical-check', async (_req: Request, res: Response) => {
    try {
      const snapshot = await getNovaSourceSnapshot(false);
      const origin = new URL(snapshot.publicUrl).origin;
      const urls = [...new Set(snapshot.sitemapUrls)].filter((value) => {
        try { return new URL(value).origin === origin && new URL(value).protocol === 'https:'; }
        catch { return false; }
      }).slice(0, 10);
      const results = await Promise.all(urls.map(async (url) => {
        const started = Date.now();
        try {
          const response = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'NOVA-SEO-Monitor/5.0', Accept: 'text/html' } });
          const finalUrl = response.url || url;
          if (new URL(finalUrl).origin !== origin) return { url, status: response.status, durationMs: Date.now() - started, finalUrl, title: '', description: '', canonical: '', robots: '', h1Count: 0, issues: ['Redirected outside the NOVA website'] };
          const contentType = response.headers.get('content-type') || '';
          const html = contentType.includes('text/html') ? (await response.text()).slice(0, 350_000) : '';
          const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || '';
          const description = html.match(/<meta\b(?=[^>]*\bname\s*=\s*["']description["'])(?=[^>]*\bcontent\s*=\s*["']([^"']*)["'])[^>]*>/i)?.[1]?.trim() || '';
          const canonical = html.match(/<link\b(?=[^>]*\brel\s*=\s*["']canonical["'])(?=[^>]*\bhref\s*=\s*["']([^"']+)["'])[^>]*>/i)?.[1]?.trim() || '';
          const robots = html.match(/<meta\b(?=[^>]*\bname\s*=\s*["']robots["'])(?=[^>]*\bcontent\s*=\s*["']([^"']*)["'])[^>]*>/i)?.[1]?.trim() || '';
          const h1Count = (html.match(/<h1\b/gi) || []).length;
          const issues: string[] = [];
          if (!response.ok) issues.push(`HTTP ${response.status}`);
          if (!contentType.includes('text/html')) issues.push('Response is not HTML');
          else {
            if (!title) issues.push('Missing HTML title');
            if (!description) issues.push('Missing meta description');
            if (!canonical) issues.push('Missing canonical link');
            else { try { if (new URL(canonical, finalUrl).origin !== origin) issues.push('Canonical points outside the NOVA website'); } catch { issues.push('Invalid canonical URL'); } }
            if (/\bnoindex\b/i.test(robots)) issues.push('Robots meta contains noindex');
            if (h1Count === 0) issues.push('No H1 heading detected');
            if (h1Count > 1) issues.push(`Multiple H1 headings detected (${h1Count})`);
          }
          return { url, status: response.status, durationMs: Date.now() - started, finalUrl, title: title.slice(0, 180), description: description.slice(0, 260), canonical, robots, h1Count, issues };
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Request failed';
          return { url, status: null, durationMs: Date.now() - started, finalUrl: url, title: '', description: '', canonical: '', robots: '', h1Count: 0, issues: [/timeout|abort/i.test(message) ? 'Request timed out after 5 seconds' : message.slice(0, 180)] };
        }
      }));
      res.json({ checkedAt: new Date().toISOString(), checked: results.length, pagesWithIssues: results.filter((item) => item.issues.length).length, results, limitations: ['This is a bounded sample of up to 10 sitemap pages, not a full-site crawl.', 'Metadata is inspected in the server-returned HTML; JavaScript-rendered changes are not evaluated.', 'A missing canonical is reported as a review item; some sites intentionally omit canonical tags.'] });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Technical SEO checks failed.' });
    }
  });

  // SEO Monitoring 6.0: persist scan history in Supabase when configured and create actionable alerts.
  admin.post('/seo/monitoring/run', async (req: Request, res: Response) => {
    try {
      const snapshot = await getNovaSourceSnapshot(true);
      const submittedIssues = Array.isArray(req.body?.issues) ? req.body.issues.slice(0, 500) : [];
      const normalizedIssues: Record<string, unknown>[] = submittedIssues.filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'));
      const issueIds = normalizedIssues.map((item) => typeof item.id === 'string' ? item.id.slice(0, 300) : '').filter(Boolean);
      const criticalCount = normalizedIssues.filter((item) => item.severity === 'critical').length;
      const warningCount = normalizedIssues.filter((item) => item.severity === 'warning').length;
      const infoCount = normalizedIssues.filter((item) => item.severity === 'info').length;
      const auditedAt = new Date().toISOString();
      const metadata = { sourceSha: snapshot.sourceSha, pagesInRegistry: snapshot.tools.length, guidesInRegistry: snapshot.guides.length, issueIds, issueCount: issueIds.length, criticalCount, warningCount, infoCount };

      if (isSupabaseServerConfigured()) {
        await writeAdminAudit(req.owner?.email || 'admin', 'seo.monitoring_run', 'seo_monitoring', auditedAt, metadata);
        if (criticalCount > 0 || warningCount > 0) {
          const severity = criticalCount > 0 ? 'error' : 'warning';
          const title = criticalCount > 0 ? 'Critical SEO monitoring issues detected' : 'SEO monitoring needs attention';
          const message = `Latest scan found ${criticalCount} critical, ${warningCount} warning and ${infoCount} informational issue(s).`;
          await supabaseJson('/rest/v1/admin_notifications', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify([{ id: crypto.randomUUID(), title, message, severity, related_type: 'seo_monitoring', related_id: auditedAt, status: 'unread', created_at: auditedAt }]),
          }).catch(() => undefined);
        }
      } else {
        recordAuditLog({ actorId: req.owner?.email || 'admin', action: 'seo.monitoring_run', targetType: 'seo_monitoring', targetId: auditedAt, result: 'success', metadata });
        if (criticalCount > 0 || warningCount > 0) {
          createNotification({
            title: criticalCount > 0 ? 'Critical SEO monitoring issues detected' : 'SEO monitoring needs attention',
            message: `Latest scan found ${criticalCount} critical, ${warningCount} warning and ${infoCount} informational issue(s).`,
            severity: criticalCount > 0 ? 'error' : 'warning',
            relatedType: 'seo_monitoring',
            relatedId: auditedAt,
          });
        }
      }
      res.json({ ok: true, auditedAt, issueCount: issueIds.length, criticalCount, warningCount, infoCount, persisted: isSupabaseServerConfigured(), message: 'SEO monitoring scan recorded.' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to record monitoring run.' });
    }
  });

  admin.get('/seo/monitoring/history', async (_req: Request, res: Response) => {
    try {
      const rows = isSupabaseServerConfigured()
        ? await supabaseJson<Array<{ id: string; target_id: string; safe_metadata: unknown; created_at: string }>>('/rest/v1/admin_audit_logs?action=eq.seo.monitoring_run&select=id,target_id,safe_metadata,created_at&order=created_at.desc&limit=10')
        : getDb().prepare("SELECT id, target_id, safe_metadata, created_at FROM admin_audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT 10").all('seo.monitoring_run') as Array<{ id: string; target_id: string; safe_metadata: unknown; created_at: string }>;
      res.json({ items: rows.map((row) => {
        const metadata = parseStoredJson<Record<string, unknown>>(row.safe_metadata, {});
        return { id: row.id, auditedAt: row.target_id, createdAt: row.created_at, issueIds: Array.isArray(metadata.issueIds) ? metadata.issueIds.filter((id): id is string => typeof id === 'string') : [], issueCount: Number(metadata.issueCount || 0), criticalCount: Number(metadata.criticalCount || 0), warningCount: Number(metadata.warningCount || 0), infoCount: Number(metadata.infoCount || 0), pagesInRegistry: Number(metadata.pagesInRegistry || 0) };
      }) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not load monitoring history.' });
    }
  });

  admin.post('/seo/inspect-url', async (req: Request, res: Response) => {
    const url = cleanStr(req.body?.url, 2048);
    if (!url) {
      res.status(400).json({ error: 'A page URL is required.' });
      return;
    }
    try {
      const result = await inspectSearchConsoleUrl(url);
      res.json({ ok: true, result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'URL inspection failed.';
      const status = /does not belong|valid absolute|HTTPS|GSC_SITE_URL/i.test(message) ? 400 : 502;
      res.status(status).json({ ok: false, error: message });
    }
  });

  admin.get('/seo/audit-history', (_req: Request, res: Response) => {
    try {
      const rows = getDb().prepare(
        "SELECT id, actor_id, action, target_id, result, safe_metadata, created_at FROM admin_audit_logs WHERE action = ? ORDER BY created_at DESC LIMIT 30"
      ).all('seo.public_audit') as Array<{
        id: string; actor_id: string; action: string; target_id: string; result: string; safe_metadata: string; created_at: string;
      }>;
      res.json({ items: rows.map((row) => ({
        id: row.id,
        actor: row.actor_id,
        auditedAt: row.target_id,
        result: row.result,
        metadata: parseStoredJson(row.safe_metadata, {}),
        createdAt: row.created_at,
      })) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not load SEO audit history.' });
    }
  });

  // 9. Full Public Website Audit
  admin.get('/audit-public', async (req: Request, res: Response) => {
    const audit = await runPublicWebsiteAudit();
    const auditId = audit.auditedAt;
    const result = audit.summary.critical > 0 ? 'failed' : 'success';
    recordAuditLog({
      actorId: req.owner?.email || 'admin',
      action: 'seo.public_audit',
      targetType: 'seo_audit',
      targetId: auditId,
      result,
      metadata: { ...audit.summary, httpStatus: audit.httpStatus, findings: audit.findings.length },
    });
    void writeAdminAudit(req.owner?.email || 'admin', 'seo.public_audit', 'seo_audit', auditId, {
      ...audit.summary, httpStatus: audit.httpStatus, findings: audit.findings.length,
    }).catch(() => undefined);
    res.json(audit);
  });

  // 10. Website Settings
  // Owner profile: stored separately from public site settings and always scoped to the authenticated owner.
  admin.get('/profile', async (req: Request, res: Response) => {
    try {
      const rows = isSupabaseServerConfigured()
        ? await supabaseJson<Array<{ value: Record<string, unknown>; updated_at: string }>>('/rest/v1/admin_settings?key=eq.owner_profile&select=value,updated_at&limit=1')
        : [];
      const local = isSupabaseServerConfigured() ? null : getDb().prepare("SELECT value, updated_at FROM admin_settings WHERE key = 'owner_profile'").get() as { value: string; updated_at: string } | undefined;
      const raw = rows[0]?.value || (local ? JSON.parse(local.value) : {});
      res.json({
        profile: {
          displayName: cleanStr(raw.displayName, 80) || 'NOVA Owner',
          avatarUrl: cleanStr(raw.avatarUrl, 500),
          email: req.owner!.email,
        },
        updatedAt: rows[0]?.updated_at || local?.updated_at || null,
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load owner profile.' });
    }
  });

  admin.put('/profile', async (req: Request, res: Response) => {
    const displayName = cleanStr(req.body?.displayName, 80);
    const avatarUrl = cleanStr(req.body?.avatarUrl, 500);
    if (!displayName) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    if (avatarUrl && (!/^https:\/\//i.test(avatarUrl) || avatarUrl.length > 500)) {
      res.status(400).json({ error: 'Avatar must be a valid HTTPS URL.' });
      return;
    }
    const now = new Date().toISOString();
    const profile = { displayName, avatarUrl };
    try {
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_settings?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify([{ key: 'owner_profile', value: profile, is_public: false, updated_by: req.owner!.email, updated_at: now }]),
        });
      } else {
        getDb().prepare(
          "INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at) VALUES ('owner_profile', ?, 0, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
        ).run(JSON.stringify(profile), req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'profile.update', targetType: 'owner_profile', targetId: req.owner!.email, result: 'success', metadata: { displayName, avatarChanged: Boolean(avatarUrl) } });
      await writeAdminAudit(req.owner!.email, 'profile.update', 'owner_profile', req.owner!.email, { displayName, avatarChanged: Boolean(avatarUrl) });
      res.json({ ok: true, profile: { ...profile, email: req.owner!.email }, updatedAt: now });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save owner profile.' });
    }
  });

  admin.get('/settings', async (_req: Request, res: Response) => {
    try {
      let row: AdminSettingRecord | undefined;
      let historyRow: AdminSettingRecord | undefined;
      if (isSupabaseServerConfigured()) {
        const [rows, historyRows] = await Promise.all([
          supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config&select=*'),
          supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config_history&select=*'),
        ]);
        row = rows[0]; historyRow = historyRows[0];
      } else {
        const db = getDb();
        row = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config'").get() as AdminSettingRecord | undefined;
        historyRow = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config_history'").get() as AdminSettingRecord | undefined;
      }
      res.json({
        settings: row ? parseStoredJson(row.value, {}) : {},
        updatedBy: row?.updated_by || null,
        updatedAt: row?.updated_at || null,
        revisions: historyRow ? parseStoredJson(historyRow.value, []) : [],
      });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load settings.' }); }
  });

  admin.put('/settings', async (req: Request, res: Response) => {
    const incoming = req.body?.settings;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      res.status(400).json({ error: 'Valid settings object is required.' }); return;
    }
    try {
      const sanitized = {
        siteName: cleanStr(incoming.siteName, 100) || 'NOVA Tools',
        siteDescription: cleanStr(incoming.siteDescription, 400),
        publicUrl: cleanStr(incoming.publicUrl, 200) || 'https://nova-tools-dun.vercel.app',
        logoUrl: cleanStr(incoming.logoUrl, 200),
        contactEmail: cleanStr(incoming.contactEmail, 150) || 'exe.arpan45@gmail.com',
        githubRepoUrl: cleanStr(incoming.githubRepoUrl, 200) || 'https://github.com/exearpan45/Nova-Tools',
        announcementBanner: {
          enabled: Boolean(incoming.announcementBanner?.enabled),
          text: cleanStr(incoming.announcementBanner?.text, 240),
          linkUrl: cleanStr(incoming.announcementBanner?.linkUrl, 200),
        },
        maintenanceMode: Boolean(incoming.maintenanceMode),
        defaultTheme: ['dark', 'light', 'system'].includes(incoming.defaultTheme) ? incoming.defaultTheme : 'dark',
        featureFlags: {
          ratingsEnabled: incoming.featureFlags?.ratingsEnabled !== false,
          contactFormEnabled: incoming.featureFlags?.contactFormEnabled !== false,
          guidesEnabled: incoming.featureFlags?.guidesEnabled !== false,
          pwaEnabled: incoming.featureFlags?.pwaEnabled !== false,
        },
      };
      const now = new Date().toISOString();
      const publicConfig = {
        siteName: sanitized.siteName,
        siteDescription: sanitized.siteDescription,
        publicUrl: sanitized.publicUrl,
        logoUrl: sanitized.logoUrl,
        contactEmail: sanitized.contactEmail,
        githubRepoUrl: sanitized.githubRepoUrl,
        announcementBanner: sanitized.announcementBanner,
        maintenanceMode: sanitized.maintenanceMode,
        defaultTheme: sanitized.defaultTheme,
        featureFlags: sanitized.featureFlags,
        updatedAt: now,
      };
      const githubResult = await commitToNovaGitHub({
        filePath: 'public/site-config.json',
        content: JSON.stringify(publicConfig, null, 2) + '\n',
        commitMessage: 'admin: publish public website configuration',
        actorEmail: req.owner!.email,
        branchName: 'main',
      });
      if (!githubResult.ok) { res.status(githubResult.status).json({ error: githubResult.error, savedLocally: false }); return; }
      let previous: Record<string, unknown> | null = null;
      let history: Array<Record<string, unknown>> = [];
      if (isSupabaseServerConfigured()) {
        const rows = await supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config&select=*');
        const hist = await supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config_history&select=*');
        previous = rows[0]?.value ? parseStoredJson(rows[0].value, null) : null;
        history = hist[0]?.value ? parseStoredJson(hist[0].value, []) : [];
      } else {
        const db = getDb();
        const old = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config'").get() as AdminSettingRecord | undefined;
        const hist = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config_history'").get() as AdminSettingRecord | undefined;
        previous = old?.value ? parseStoredJson(old.value, null) : null;
        history = hist?.value ? parseStoredJson(hist.value, []) : [];
      }
      const revision = { id: crypto.randomUUID(), actor: req.owner!.email, createdAt: now, before: previous, after: sanitized, action: 'update' };
      history = [...history, revision].slice(-100);
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_settings?on_conflict=key', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify([
            { key: 'site_config', value: JSON.stringify(sanitized), is_public: 1, updated_by: req.owner!.email, updated_at: now },
            { key: 'site_config_history', value: JSON.stringify(history), is_public: 0, updated_by: req.owner!.email, updated_at: now },
          ]),
        });
      } else {
        const db = getDb();
        db.prepare(`INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at)
          VALUES ('site_config', ?, 1, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
        ).run(JSON.stringify(sanitized), req.owner!.email, now);
        db.prepare(`INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at)
          VALUES ('site_config_history', ?, 0, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
        ).run(JSON.stringify(history), req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'settings.update', targetType: 'site_config', targetId: 'site_config',
        result: 'success', metadata: { maintenanceMode: sanitized.maintenanceMode, revisionId: revision.id } });
      res.json({ ok: true, settings: sanitized, updatedAt: now, revisions: history, githubCommit: githubResult, note: 'Public site configuration committed. Vercel will publish it after the production build.' });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to save settings.' }); }
  });

  admin.post('/settings/rollback/:revisionId', async (req: Request, res: Response) => {
    try {
      const revisionId = cleanStr(req.params.revisionId, 100);
      let history: Array<Record<string, unknown>> = [];
      let current: Record<string, unknown> | null = null;
      if (isSupabaseServerConfigured()) {
        const rows = await supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config&select=*');
        const hist = await supabaseJson<AdminSettingRecord[]>('/rest/v1/admin_settings?key=eq.site_config_history&select=*');
        current = rows[0]?.value ? parseStoredJson(rows[0].value, null) : null;
        history = hist[0]?.value ? parseStoredJson(hist[0].value, []) : [];
      } else {
        const db = getDb();
        const row = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config'").get() as AdminSettingRecord | undefined;
        const hist = db.prepare("SELECT * FROM admin_settings WHERE key = 'site_config_history'").get() as AdminSettingRecord | undefined;
        current = row?.value ? parseStoredJson(row.value, null) : null;
        history = hist?.value ? parseStoredJson(hist.value, []) : [];
      }
      const target = history.find((item) => item.id === revisionId);
      if (!target || !target.before || typeof target.before !== 'object') { res.status(404).json({ error: 'This revision has no restorable previous configuration.' }); return; }
      const restored = target.before as Record<string, unknown>;
      const now = new Date().toISOString();
      const publicConfig = {
        siteName: restored.siteName, siteDescription: restored.siteDescription, publicUrl: restored.publicUrl,
        logoUrl: restored.logoUrl, contactEmail: restored.contactEmail, githubRepoUrl: restored.githubRepoUrl,
        announcementBanner: restored.announcementBanner, maintenanceMode: restored.maintenanceMode,
        defaultTheme: restored.defaultTheme, featureFlags: restored.featureFlags, updatedAt: now,
      };
      const githubCommit = await commitToNovaGitHub({
        filePath: 'public/site-config.json', content: JSON.stringify(publicConfig, null, 2) + '\\n',
        commitMessage: 'admin: rollback public website configuration', actorEmail: req.owner!.email, branchName: 'main',
      });
      if (!githubCommit.ok) { res.status(githubCommit.status).json({ error: githubCommit.error }); return; }
      history = [...history, { id: crypto.randomUUID(), actor: req.owner!.email, createdAt: now, before: current, after: restored, action: 'rollback', restoredRevisionId: revisionId }].slice(-100);
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_settings?on_conflict=key', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify([
            { key: 'site_config', value: JSON.stringify(restored), is_public: 1, updated_by: req.owner!.email, updated_at: now },
            { key: 'site_config_history', value: JSON.stringify(history), is_public: 0, updated_by: req.owner!.email, updated_at: now },
          ]),
        });
      } else {
        const db = getDb();
        db.prepare("UPDATE admin_settings SET value = ?, updated_by = ?, updated_at = ? WHERE key = 'site_config'").run(JSON.stringify(restored), req.owner!.email, now);
        db.prepare("UPDATE admin_settings SET value = ?, updated_by = ?, updated_at = ? WHERE key = 'site_config_history'").run(JSON.stringify(history), req.owner!.email, now);
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'settings.rollback', targetType: 'site_config', targetId: 'site_config',
        result: 'success', metadata: { revisionId } });
      res.json({ ok: true, settings: restored, updatedAt: now, revisions: history, githubCommit });
    } catch (err) { res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to restore settings.' }); }
  });

  // 11. Security & Audit Logs
  admin.get('/audit', (req: Request, res: Response) => {
    const actionFilter = cleanStr(req.query.action, 60);
    const resultFilter = cleanStr(req.query.result, 20);
    const db = getDb();
    let logs = db
      .prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 200')
      .all() as unknown as AdminAuditLogRecord[];
    if (actionFilter) logs = logs.filter((l) => l.action.includes(actionFilter));
    if (resultFilter) logs = logs.filter((l) => l.result === resultFilter);
    res.json({ logs });
  });

  admin.get('/security', (_req: Request, res: Response) => {
    const authStatus = getAuthStatus();
    res.json({
      ownerEmail: getOwnerEmail(),
      authMode: authStatus.authMode,
      supabaseConfigured: isSupabaseServerConfigured(),
      rlsMigrationReady: true,
      migrationFile: 'supabase/migrations/001_nova_control_center.sql',
      protections: [
        { name: 'Server-Side Owner Allowlist', status: 'active', detail: `Restricted to ${getOwnerEmail()}` },
        { name: 'API Route Authorization Middleware', status: 'active', detail: 'Every /api/admin/* endpoint enforces Bearer verification' },
        { name: 'Login Rate Limiting', status: 'active', detail: 'Max 12 auth requests per 15-minute window per IP' },
        { name: 'Memory-Only Session Token', status: 'active', detail: 'Tokens kept in JS memory, never localStorage' },
        { name: 'Secret Isolation', status: 'active', detail: 'Service-role, GitHub, Resend, and Google keys strictly server-only' },
        {
          name: 'PostgreSQL Row Level Security',
          status: isSupabaseServerConfigured() ? 'ready_on_supabase' : 'migration_prepared',
          detail: 'Owner-only RLS policies defined in 001_nova_control_center.sql',
        },
      ],
    });
  });

  // 12. Integration Center
  admin.get('/integrations', async (_req: Request, res: Response) => {
    const integrations = await checkAllIntegrations();
    res.json({ integrations, envManifest: getEnvironmentManifest() });
  });

  admin.post('/integrations/check', async (req: Request, res: Response) => {
    const integrations = await checkAllIntegrations();
    recordAuditLog({
      actorId: req.owner!.email,
      action: 'integrations.health_check',
      targetType: 'integrations',
      targetId: 'all',
      result: 'success',
    });
    res.json({ integrations, envManifest: getEnvironmentManifest() });
  });

  // Browser runtime error intake. Owner-authenticated; diagnostic payloads are bounded and scrubbed.
  admin.post('/client-errors', async (req: Request, res: Response) => {
    const name = cleanStr(req.body?.name, 100).replace(/[<>]/g, '');
    const message = cleanStr(req.body?.message, 700).replace(/[<>]/g, '');
    const stack = cleanStr(req.body?.stack, 1400)
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/([?&](?:token|key|secret|password)=)[^&\s]+/gi, '$1[redacted]')
      .replace(/[<>]/g, '');
    const page = cleanStr(req.body?.page, 180).split('?')[0].split('#')[0];
    if (!message) { res.status(400).json({ error: 'A non-empty error message is required.' }); return; }
    const title = 'Browser runtime error' + (name ? ': ' + name : '');
    const detail = [message, page ? 'Page: ' + page : '', stack ? 'Stack (scrubbed): ' + stack : ''].filter(Boolean).join('\n');
    try {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      if (isSupabaseServerConfigured()) {
        await supabaseJson('/rest/v1/admin_notifications', {
          method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify([{ id, title, message: detail.slice(0, 2200), severity: 'error', related_type: 'feature_error', related_id: null, status: 'unread', created_at: now }]),
        });
      } else {
        createNotification({ title, message: detail.slice(0, 2200), severity: 'error', relatedType: 'feature_error' });
      }
      recordAuditLog({ actorId: req.owner!.email, action: 'monitoring.browser_error', targetType: 'runtime_error', targetId: id, result: 'success', metadata: { name: name.slice(0, 80), page } });
      res.status(201).json({ ok: true, id });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to record browser error.' });
    }
  });

  // 13. Notifications
  admin.get('/notifications', async (req: Request, res: Response) => {
    const status = cleanStr(req.query.status, 20);
    try {
      // Public NOVA feedback triggers write to Supabase; read from that same source.
      let notifications: AdminNotificationRecord[];
      let unreadCount = 0;
      if (isSupabaseServerConfigured()) {
        const [rows, countResponse] = await Promise.all([
          supabaseJson<AdminNotificationRecord[]>('/rest/v1/admin_notifications?select=*&order=created_at.desc&limit=100'),
          supabaseServiceFetch('/rest/v1/admin_notifications?select=id&status=eq.unread', {
            headers: { Prefer: 'count=exact', Range: '0-0' },
          }),
        ]);
        if (!countResponse.ok) throw new Error(`Unable to count unread notifications (${countResponse.status}).`);
        await countResponse.text();
        const contentRange = countResponse.headers.get('content-range') || '';
        const exactCount = Number(contentRange.split('/').pop());
        notifications = rows;
        unreadCount = Number.isFinite(exactCount) ? exactCount : rows.filter((n) => n.status === 'unread').length;
      } else {
        notifications = getDb().prepare('SELECT * FROM admin_notifications ORDER BY created_at DESC LIMIT 1000').all() as unknown as AdminNotificationRecord[];
        unreadCount = (getDb().prepare("SELECT COUNT(*) as c FROM admin_notifications WHERE status = 'unread'").get() as { c: number }).c;
      }
      if (status && ['unread', 'read', 'archived'].includes(status)) {
        notifications = notifications.filter((n) => n.status === status);
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.json({ unreadCount, notifications });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load notifications.' });
    }
  });

  admin.patch('/notifications/:id', async (req: Request, res: Response) => {
    const id = cleanStr(req.params.id, 100);
    const status = cleanStr(req.body?.status, 20);
    if (!['unread', 'read', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Invalid notification status.' });
      return;
    }
    try {
      if (isSupabaseServerConfigured()) {
        const rows = await supabaseJson<AdminNotificationRecord[]>(
          '/rest/v1/admin_notifications?id=eq.' + encodeURIComponent(id) + '&select=id',
          { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status }) }
        );
        if (!rows.length) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
      } else {
        const info = getDb().prepare('UPDATE admin_notifications SET status = ? WHERE id = ?').run(status, id);
        if (info.changes === 0) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update notification.' });
    }
  });

  admin.post('/notifications/bulk', async (req: Request, res: Response) => {
    const status = cleanStr(req.body?.status, 20);
    const scope = cleanStr(req.body?.scope, 20);
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 100)
      : [];
    if (!['read', 'unread', 'archived'].includes(status) || (scope !== 'unread' && ids.length === 0)) {
      res.status(400).json({ error: 'Choose a valid status and either unread scope or notification IDs.' });
      return;
    }
    try {
      if (isSupabaseServerConfigured()) {
        const filter = scope === 'unread' ? 'status=eq.unread' : `id=in.(${ids.join(',')})`;
        const rows = await supabaseJson<AdminNotificationRecord[]>(`/rest/v1/admin_notifications?${filter}&select=id`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status }),
        });
        res.json({ ok: true, updated: rows.length });
      } else {
        const db = getDb();
        const info = scope === 'unread'
          ? db.prepare("UPDATE admin_notifications SET status = ? WHERE status = 'unread'").run(status)
          : (() => { const update = db.prepare('UPDATE admin_notifications SET status = ? WHERE id = ?'); let count = 0; for (const id of ids) count += Number(update.run(status, id).changes); return { changes: count }; })();
        res.json({ ok: true, updated: Number(info.changes) });
      }
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to update notifications.' });
    }
  });

  // Also check raw file viewer helper for SEO/Audit inspection
  admin.get('/repo-file', async (req: Request, res: Response) => {
    const filePath = cleanStr(req.query.path, 200);
    const allowed = ['public/robots.txt', 'public/sitemap.xml', 'vercel.json', 'public/sw.js', 'api/contact.js', 'api/ratings.js'];
    if (!allowed.includes(filePath)) {
      res.status(400).json({ error: 'File path is not in the inspectable allowlist.' });
      return;
    }
    try {
      const content = await fetchRepoRawFile(filePath);
      res.json({ path: filePath, content });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to fetch repository file.' });
    }
  });

  // Daily Website Intelligence Report: owner-only configuration and manual delivery.
  admin.get('/daily-report', async (req: Request, res: Response) => {
    try {
      const settings = await getDailyReportSettings(req.owner!.email);
      res.json({
        settings,
        delivery: {
          emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim() && process.env.RESEND_FROM_EMAIL?.trim()),
          cronConfigured: Boolean(process.env.CRON_SECRET?.trim()),
          whatsappConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_TO?.trim()),
          schedule: 'Daily · approximately 09:00 Asia/Kolkata',
        },
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to load daily report settings.' });
    }
  });

  admin.put('/daily-report', async (req: Request, res: Response) => {
    try {
      const settings = await saveDailyReportSettings(req.body?.settings, req.owner!.email);
      recordAuditLog({ actorId: req.owner!.email, action: 'daily_report.settings_update', targetType: 'daily_report', targetId: 'daily_report_config', result: 'success', metadata: { enabled: settings.enabled, recipient: settings.recipient } });
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save daily report settings.' });
    }
  });

  admin.post('/daily-report/send', async (req: Request, res: Response) => {
    try {
      const result = await sendDailyWebsiteReport(req.owner!.email, true);
      recordAuditLog({ actorId: req.owner!.email, action: 'daily_report.manual_send', targetType: 'daily_report', targetId: 'daily_report_config', result: result.ok ? 'success' : 'failed' });
      res.status(result.ok ? 200 : 502).json(result);
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to send daily report.' });
    }
  });

  // Vercel Cron entry point. It is deliberately disabled unless CRON_SECRET is configured.
  router.get('/cron/daily-report', async (req: Request, res: Response) => {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) { res.status(503).json({ error: 'Daily report cron is not configured: CRON_SECRET is missing.' }); return; }
    if (req.headers.authorization !== 'Bearer ' + secret) { res.status(401).json({ error: 'Unauthorized cron request.' }); return; }
    try {
      const result = await sendDailyWebsiteReport(getOwnerEmail(), false);
      res.status(result.ok ? 200 : 502).json(result);
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Daily report execution failed.' });
    }
  });
  router.use('/admin', admin);
  return router;
}
