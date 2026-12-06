import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface OwnerCredentialRecord {
  email: string;
  password_hash: string;
  salt: string;
  claimed_at: string;
  updated_at: string;
}

export interface AdminSettingRecord {
  key: string;
  value: string; // JSON string
  is_public: number;
  updated_by: string;
  updated_at: string;
}

export interface AdminCategoryRecord {
  id: string;
  name: string;
  description: string;
  icon: string;
  accent_color: string;
  sort_order: number;
  is_visible: number;
  updated_by: string;
  updated_at: string;
}

export interface AdminToolOverrideRecord {
  tool_id: string;
  slug: string;
  status: 'active' | 'disabled' | 'archived';
  is_visible: number;
  featured: number;
  pending_patch: string | null;
  last_synced_sha: string | null;
  updated_by: string;
  updated_at: string;
}

export interface AdminContentRecord {
  id: string;
  title: string;
  slug: string;
  content_type: 'announcement' | 'changelog' | 'page' | 'guide';
  body: string;
  excerpt: string;
  status: 'draft' | 'published' | 'unpublished';
  featured: number;
  author: string;
  published_commit_sha: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface AdminContentRevisionRecord {
  id: string;
  content_id: string;
  revision_number: number;
  title: string;
  body: string;
  status: string;
  editor: string;
  created_at: string;
}

export interface AdminContactMessageRecord {
  id: string;
  ticket_id: string;
  category: string;
  sender_name: string;
  sender_email: string;
  message: string;
  status: 'unread' | 'read' | 'archived';
  delivery_status: string;
  replied_at: string | null;
  created_at: string;
}

export interface AdminMessageReplyRecord {
  id: string;
  message_id: string;
  subject: string;
  body: string;
  sent_by: string;
  provider: string;
  provider_message_id: string | null;
  delivery_status: 'sent' | 'failed' | 'queued';
  error_detail: string | null;
  created_at: string;
}

export interface AdminModerationActionRecord {
  id: string;
  target_type: string;
  target_id: string;
  tool_slug: string;
  action: 'flagged' | 'hidden' | 'restored' | 'reviewed';
  reason: string;
  actor_email: string;
  created_at: string;
}

export interface AdminAuditLogRecord {
  id: string;
  actor_id: string;
  action: string;
  target_type: string;
  target_id: string;
  result: 'success' | 'denied' | 'failed';
  safe_metadata: string;
  created_at: string;
}

export interface AdminNotificationRecord {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  related_type: string | null;
  related_id: string | null;
  status: 'unread' | 'read' | 'archived';
  created_at: string;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = process.env.NOVA_DB_PATH || path.resolve(process.cwd(), '.data', 'nova-control.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS admin_owner_credential (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      claimed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'Layers',
      accent_color TEXT NOT NULL DEFAULT '#6366f1',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_tool_overrides (
      tool_id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active',
      is_visible INTEGER NOT NULL DEFAULT 1,
      featured INTEGER NOT NULL DEFAULT 0,
      pending_patch TEXT,
      last_synced_sha TEXT,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_content (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      content_type TEXT NOT NULL DEFAULT 'announcement',
      body TEXT NOT NULL DEFAULT '',
      excerpt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      featured INTEGER NOT NULL DEFAULT 0,
      author TEXT NOT NULL,
      published_commit_sha TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      published_at TEXT
    );

    CREATE TABLE IF NOT EXISTS admin_content_revisions (
      id TEXT PRIMARY KEY,
      content_id TEXT NOT NULL REFERENCES admin_content(id) ON DELETE CASCADE,
      revision_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL,
      editor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_contact_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      sender_name TEXT NOT NULL DEFAULT '',
      sender_email TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unread',
      delivery_status TEXT NOT NULL DEFAULT 'received',
      replied_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_message_replies (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL REFERENCES admin_contact_messages(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      sent_by TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'resend',
      provider_message_id TEXT,
      delivery_status TEXT NOT NULL,
      error_detail TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_moderation_actions (
      id TEXT PRIMARY KEY,
      target_type TEXT NOT NULL DEFAULT 'rating_feedback',
      target_id TEXT NOT NULL,
      tool_slug TEXT NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      actor_email TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      result TEXT NOT NULL,
      safe_metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      related_type TEXT,
      related_id TEXT,
      status TEXT NOT NULL DEFAULT 'unread',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_integrations (
      provider TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      last_checked_at TEXT,
      last_success_at TEXT,
      last_sync_at TEXT,
      last_error TEXT,
      metadata TEXT NOT NULL DEFAULT '{}'
    );
  `);

  // Initialize structural site settings (real public NOVA Tools configuration) if empty
  const existingSettings = db.prepare('SELECT COUNT(*) as count FROM admin_settings').get() as { count: number };
  if (existingSettings.count === 0) {
    const now = new Date().toISOString();
    const initialSiteSettings = {
      siteName: 'NOVA Tools',
      siteDescription: 'Explore 107 free browser-based tools across 12 suites, plus 20 practical guides for PDFs, images, text, data and development. No signup required.',
      publicUrl: 'https://nova-tools-dun.vercel.app',
      logoUrl: 'https://nova-tools-dun.vercel.app/nova-brand.svg',
      contactEmail: 'exe.arpan45@gmail.com',
      githubRepoUrl: 'https://github.com/exearpan45/Nova-Tools',
      announcementBanner: {
        enabled: false,
        text: '',
        linkUrl: '',
      },
      maintenanceMode: false,
      defaultTheme: 'dark',
      featureFlags: {
        ratingsEnabled: true,
        contactFormEnabled: true,
        guidesEnabled: true,
        pwaEnabled: true,
      },
    };
    db.prepare(
      'INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('site_config', JSON.stringify(initialSiteSettings), 1, 'system-init', now);
  }

  dbInstance = db;
  return db;
}

export function resetDbForTests(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function recordAuditLog(params: {
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  result: 'success' | 'denied' | 'failed';
  metadata?: Record<string, unknown>;
}): void {
  const db = getDb();
  const safeMeta: Record<string, unknown> = {};
  if (params.metadata) {
    for (const [k, v] of Object.entries(params.metadata)) {
      const lower = k.toLowerCase();
      if (lower.includes('token') || lower.includes('secret') || lower.includes('password') || lower.includes('key')) {
        continue;
      }
      safeMeta[k] = v;
    }
  }
  db.prepare(
    'INSERT INTO admin_audit_logs (id, actor_id, action, target_type, target_id, result, safe_metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    params.actorId,
    params.action,
    params.targetType,
    params.targetId,
    params.result,
    JSON.stringify(safeMeta),
    new Date().toISOString()
  );
}

export function createNotification(params: {
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  relatedType?: string;
  relatedId?: string;
}): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO admin_notifications (id, title, message, severity, related_type, related_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    crypto.randomUUID(),
    params.title,
    params.message,
    params.severity,
    params.relatedType || null,
    params.relatedId || null,
    'unread',
    new Date().toISOString()
  );
}

export function isSupabaseServerConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export async function supabaseServiceFetch(pathAndQuery: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error('Supabase server credentials are not configured.');
  }
  const headers = new Headers(init.headers || {});
  headers.set('apikey', serviceKey);
  headers.set('Authorization', `Bearer ${serviceKey}`);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${url}${pathAndQuery}`, {
    ...init,
    headers,
  });
}
