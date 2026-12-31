import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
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
  subject: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  tags: string[] | string;
  internal_notes: Array<{ id: string; note: string; author: string; created_at: string }> | string;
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

export interface SqliteStatementLike {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): { changes: number | bigint };
}

export interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

const SCHEMA_SQL = `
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
    subject TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal',
    tags TEXT NOT NULL DEFAULT '[]',
    internal_notes TEXT NOT NULL DEFAULT '[]',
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
`;

/**
 * Pure TypeScript in-memory fallback used only if the host runtime lacks node:sqlite
 * (for example, older serverless Node images). Keeps every admin endpoint operational.
 */
class MemoryDbFallback implements SqliteDbLike {
  private tables = new Map<string, Array<Record<string, unknown>>>([
    ['admin_owner_credential', []],
    ['admin_settings', []],
    ['admin_categories', []],
    ['admin_tool_overrides', []],
    ['admin_content', []],
    ['admin_content_revisions', []],
    ['admin_contact_messages', []],
    ['admin_message_replies', []],
    ['admin_moderation_actions', []],
    ['admin_audit_logs', []],
    ['admin_notifications', []],
    ['admin_integrations', []],
  ]);

  exec(): void {
    // Tables initialized above
  }

  close(): void {
    this.tables.clear();
  }

  private rows(table: string): Array<Record<string, unknown>> {
    let list = this.tables.get(table);
    if (!list) {
      list = [];
      this.tables.set(table, list);
    }
    return list;
  }

  prepare(rawSql: string): SqliteStatementLike {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    const tables = this.tables;
    const getRows = (t: string) => this.rows(t);

    return {
      get: (...params: unknown[]) => {
        if (sql.startsWith('SELECT COUNT(*) as count FROM admin_settings')) {
          return { count: getRows('admin_settings').length };
        }
        if (sql.startsWith("SELECT COUNT(*) as c FROM admin_contact_messages WHERE status = 'unread'")) {
          return { c: getRows('admin_contact_messages').filter((r) => r.status === 'unread').length };
        }
        if (sql.startsWith("SELECT COUNT(*) as c FROM admin_notifications WHERE status = 'unread'")) {
          return { c: getRows('admin_notifications').filter((r) => r.status === 'unread').length };
        }
        if (sql.startsWith('SELECT MAX(revision_number) as maxRev FROM admin_content_revisions WHERE content_id = ?')) {
          const cid = params[0];
          const revs = getRows('admin_content_revisions')
            .filter((r) => r.content_id === cid)
            .map((r) => Number(r.revision_number || 0));
          return { maxRev: revs.length ? Math.max(...revs) : null };
        }
        if (sql.startsWith('SELECT email FROM admin_owner_credential WHERE email = ?')) {
          return getRows('admin_owner_credential').find((r) => r.email === params[0]);
        }
        if (sql.startsWith('SELECT email, password_hash, salt, claimed_at, updated_at FROM admin_owner_credential WHERE email = ?')) {
          return getRows('admin_owner_credential').find((r) => r.email === params[0]);
        }
        if (sql.startsWith('SELECT * FROM admin_settings WHERE key = ?')) {
          return getRows('admin_settings').find((r) => r.key === params[0]);
        }
        if (sql.startsWith("SELECT * FROM admin_settings WHERE key = 'site_config'")) {
          return getRows('admin_settings').find((r) => r.key === 'site_config');
        }
        if (sql.startsWith('SELECT id FROM admin_categories WHERE id = ?')) {
          return getRows('admin_categories').find((r) => r.id === params[0]);
        }
        if (sql.startsWith('SELECT id FROM admin_content WHERE slug = ? AND id != ?')) {
          return getRows('admin_content').find((r) => r.slug === params[0] && r.id !== params[1]);
        }
        if (sql.startsWith('SELECT id FROM admin_content WHERE slug = ?')) {
          return getRows('admin_content').find((r) => r.slug === params[0]);
        }
        if (sql.startsWith('SELECT * FROM admin_content WHERE id = ?')) {
          return getRows('admin_content').find((r) => r.id === params[0]);
        }
        if (sql.startsWith('SELECT * FROM admin_content_revisions WHERE id = ? AND content_id = ?')) {
          return getRows('admin_content_revisions').find((r) => r.id === params[0] && r.content_id === params[1]);
        }
        if (sql.startsWith('SELECT * FROM admin_contact_messages WHERE id = ?')) {
          return getRows('admin_contact_messages').find((r) => r.id === params[0]);
        }
        if (sql.startsWith('SELECT last_success_at, last_sync_at FROM admin_integrations WHERE provider = ?')) {
          return getRows('admin_integrations').find((r) => r.provider === params[0]);
        }
        if (sql.includes("FROM admin_audit_logs WHERE action = 'test.scrub'")) {
          return getRows('admin_audit_logs').find((r) => r.action === 'test.scrub');
        }
        return undefined;
      },
      all: () => {
        const tableMatch = sql.match(/FROM\s+([a-zA-Z0-9_]+)/i);
        const tableName = tableMatch?.[1] || '';
        const list = [...(tables.get(tableName) || [])];
        if (sql.includes('ORDER BY created_at DESC')) {
          list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
        } else if (sql.includes('ORDER BY created_at ASC')) {
          list.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
        } else if (sql.includes('ORDER BY updated_at DESC')) {
          list.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
        } else if (sql.includes('ORDER BY revision_number DESC')) {
          list.sort((a, b) => Number(b.revision_number || 0) - Number(a.revision_number || 0));
        } else if (sql.includes('ORDER BY sort_order ASC')) {
          list.sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
        }
        const limitMatch = sql.match(/LIMIT\s+(\d+)/i);
        return limitMatch ? list.slice(0, Number(limitMatch[1])) : list;
      },
      run: (...params: unknown[]) => {
        if (sql.startsWith('INSERT INTO admin_owner_credential')) {
          getRows('admin_owner_credential').push({
            email: params[0],
            password_hash: params[1],
            salt: params[2],
            claimed_at: params[3],
            updated_at: params[4],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_settings') && sql.includes('ON CONFLICT')) {
          const rows = getRows('admin_settings');
          const idx = rows.findIndex((r) => r.key === params[0]);
          const rec = {
            key: params[0],
            value: params[1],
            is_public: params[2],
            updated_by: params[3],
            updated_at: params[4],
          };
          if (idx >= 0) rows[idx] = rec;
          else rows.push(rec);
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_settings')) {
          getRows('admin_settings').push({
            key: params[0],
            value: params[1],
            is_public: params[2],
            updated_by: params[3],
            updated_at: params[4],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_integrations')) {
          const rows = getRows('admin_integrations');
          const idx = rows.findIndex((r) => r.provider === params[0]);
          const prev = idx >= 0 ? rows[idx] : undefined;
          const rec = {
            provider: params[0],
            status: params[1],
            last_checked_at: params[2],
            last_success_at: params[3] ?? prev?.last_success_at ?? null,
            last_sync_at: params[4] ?? prev?.last_sync_at ?? null,
            last_error: params[5],
            metadata: params[6],
          };
          if (idx >= 0) rows[idx] = rec;
          else rows.push(rec);
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_tool_overrides')) {
          const rows = getRows('admin_tool_overrides');
          const idx = rows.findIndex((r) => r.tool_id === params[0]);
          const prev = idx >= 0 ? rows[idx] : undefined;
          const rec = {
            tool_id: params[0],
            slug: params[1],
            status: params[2],
            is_visible: params[3],
            featured: params[4],
            pending_patch: params[5],
            last_synced_sha: params[6] ?? prev?.last_synced_sha ?? null,
            updated_by: params[7],
            updated_at: params[8],
          };
          if (idx >= 0) rows[idx] = rec;
          else rows.push(rec);
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_categories')) {
          const rows = getRows('admin_categories');
          const idx = rows.findIndex((r) => r.id === params[0]);
          const rec = {
            id: params[0],
            name: params[1],
            description: params[2],
            icon: params[3],
            accent_color: params[4],
            sort_order: params[5],
            is_visible: params[6],
            updated_by: params[7],
            updated_at: params[8],
          };
          if (idx >= 0) rows[idx] = rec;
          else rows.push(rec);
          return { changes: 1 };
        }
        if (sql.startsWith('DELETE FROM admin_categories WHERE id = ?')) {
          const rows = getRows('admin_categories');
          const before = rows.length;
          tables.set('admin_categories', rows.filter((r) => r.id !== params[0]));
          return { changes: before - getRows('admin_categories').length };
        }
        if (sql.startsWith('INSERT INTO admin_moderation_actions')) {
          getRows('admin_moderation_actions').push({
            id: params[0],
            target_type: params[1],
            target_id: params[2],
            tool_slug: params[3],
            action: params[4],
            reason: params[5],
            actor_email: params[6],
            created_at: params[7],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_contact_messages')) {
          getRows('admin_contact_messages').push({
            id: params[0],
            ticket_id: params[1],
            category: params[2],
            sender_name: params[3],
            sender_email: params[4],
            message: params[5],
            subject: params[6],
            priority: params[7],
            tags: params[8],
            internal_notes: params[9],
            status: params[10],
            delivery_status: params[11],
            replied_at: null,
            created_at: params[12],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('DELETE FROM admin_contact_messages WHERE id = ?')) {
          const id = params[0];
          const messages = getRows('admin_contact_messages');
          const before = messages.length;
          tables.set('admin_contact_messages', messages.filter((r) => r.id !== id));
          const replies = getRows('admin_message_replies');
          tables.set('admin_message_replies', replies.filter((r) => r.message_id !== id));
          return { changes: before - getRows('admin_contact_messages').length };
        }
        if (sql.startsWith('UPDATE admin_contact_messages SET status = ?, subject = ?, priority = ?, tags = ? WHERE id = ?')) {
          const item = getRows('admin_contact_messages').find((r) => r.id === params[4]);
          if (!item) return { changes: 0 };
          item.status = params[0]; item.subject = params[1]; item.priority = params[2]; item.tags = params[3];
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_contact_messages SET internal_notes = ? WHERE id = ?')) {
          const item = getRows('admin_contact_messages').find((r) => r.id === params[1]);
          if (!item) return { changes: 0 };
          item.internal_notes = params[0]; return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_contact_messages SET status = ?, replied_at = ? WHERE id = ?')) {
          const item = getRows('admin_contact_messages').find((r) => r.id === params[2]);
          if (!item) return { changes: 0 };
          item.status = params[0];
          item.replied_at = params[1];
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_contact_messages SET status = ? WHERE id = ?')) {
          const item = getRows('admin_contact_messages').find((r) => r.id === params[1]);
          if (!item) return { changes: 0 };
          item.status = params[0];
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_message_replies')) {
          getRows('admin_message_replies').push({
            id: params[0],
            message_id: params[1],
            subject: params[2],
            body: params[3],
            sent_by: params[4],
            provider: params[5],
            provider_message_id: params[6],
            delivery_status: params[7],
            error_detail: params[8],
            created_at: params[9],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_content (')) {
          getRows('admin_content').push({
            id: params[0],
            title: params[1],
            slug: params[2],
            content_type: params[3],
            body: params[4],
            excerpt: params[5],
            status: params[6],
            featured: params[7],
            author: params[8],
            published_commit_sha: null,
            created_at: params[9],
            updated_at: params[10],
            published_at: null,
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_content_revisions')) {
          getRows('admin_content_revisions').push({
            id: params[0],
            content_id: params[1],
            revision_number: params[2],
            title: params[3],
            body: params[4],
            status: params[5],
            editor: params[6],
            created_at: params[7],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_content SET title = ?, slug = ?, body = ?, excerpt = ?, featured = ?, updated_at = ? WHERE id = ?')) {
          const item = getRows('admin_content').find((r) => r.id === params[6]);
          if (!item) return { changes: 0 };
          item.title = params[0];
          item.slug = params[1];
          item.body = params[2];
          item.excerpt = params[3];
          item.featured = params[4];
          item.updated_at = params[5];
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_content SET status = ?, published_at = ?, updated_at = ?, published_commit_sha = ? WHERE id = ?')) {
          const item = getRows('admin_content').find((r) => r.id === params[4]);
          if (!item) return { changes: 0 };
          item.status = params[0];
          item.published_at = params[1];
          item.updated_at = params[2];
          item.published_commit_sha = params[3];
          return { changes: 1 };
        }
        if (sql.startsWith("UPDATE admin_content SET status = 'unpublished', updated_at = ? WHERE id = ?")) {
          const item = getRows('admin_content').find((r) => r.id === params[1]);
          if (!item) return { changes: 0 };
          item.status = 'unpublished';
          item.updated_at = params[0];
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_content SET title = ?, body = ?, updated_at = ? WHERE id = ?')) {
          const item = getRows('admin_content').find((r) => r.id === params[3]);
          if (!item) return { changes: 0 };
          item.title = params[0];
          item.body = params[1];
          item.updated_at = params[2];
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_audit_logs')) {
          getRows('admin_audit_logs').push({
            id: params[0],
            actor_id: params[1],
            action: params[2],
            target_type: params[3],
            target_id: params[4],
            result: params[5],
            safe_metadata: params[6],
            created_at: params[7],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('INSERT INTO admin_notifications')) {
          getRows('admin_notifications').push({
            id: params[0],
            title: params[1],
            message: params[2],
            severity: params[3],
            related_type: params[4],
            related_id: params[5],
            status: params[6],
            created_at: params[7],
          });
          return { changes: 1 };
        }
        if (sql.startsWith('UPDATE admin_notifications SET status = ? WHERE id = ?')) {
          const item = getRows('admin_notifications').find((r) => r.id === params[1]);
          if (!item) return { changes: 0 };
          item.status = params[0];
          return { changes: 1 };
        }
        return { changes: 0 };
      },
    };
  }
}

let dbInstance: SqliteDbLike | null = null;
let dbBackend: 'sqlite' | 'memory-fallback' = 'sqlite';
let dbResolvedPath = ':memory:';
let dbFallbackReason: string | null = null;

function resolveDbPath(): string {
  if (process.env.NOVA_DB_PATH?.trim()) {
    return process.env.NOVA_DB_PATH.trim();
  }
  if (process.env.VERCEL === '1' || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), '.data', 'nova-control.db');
  }
  return path.resolve(process.cwd(), '.data', 'nova-control.db');
}

function openSqliteOrFallback(): SqliteDbLike {
  const require = createRequire(import.meta.url);
  let DatabaseSyncCtor: (new (dbPath: string) => SqliteDbLike) | null = null;

  try {
    const mod = require('node:sqlite') as { DatabaseSync?: new (dbPath: string) => SqliteDbLike };
    if (mod?.DatabaseSync) {
      DatabaseSyncCtor = mod.DatabaseSync;
    }
  } catch (err) {
    dbBackend = 'memory-fallback';
    dbResolvedPath = ':memory:';
    dbFallbackReason = err instanceof Error ? err.message : 'node:sqlite unavailable';
    return new MemoryDbFallback();
  }

  if (!DatabaseSyncCtor) {
    dbBackend = 'memory-fallback';
    dbResolvedPath = ':memory:';
    dbFallbackReason = 'node:sqlite DatabaseSync export unavailable';
    return new MemoryDbFallback();
  }

  const candidatePath = resolveDbPath();
  if (candidatePath !== ':memory:') {
    try {
      fs.mkdirSync(path.dirname(candidatePath), { recursive: true });
      const db = new DatabaseSyncCtor(candidatePath);
      db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${SCHEMA_SQL}`);
      dbBackend = 'sqlite';
      dbResolvedPath = candidatePath;
      dbFallbackReason = null;
      return db;
    } catch (err) {
      // Read-only filesystem or disk permission failure: fall back cleanly to :memory:
      dbFallbackReason = err instanceof Error ? err.message : 'Unable to write SQLite database file';
    }
  }

  try {
    const memDb = new DatabaseSyncCtor(':memory:');
    memDb.exec(`PRAGMA foreign_keys = ON; ${SCHEMA_SQL}`);
    dbBackend = 'sqlite';
    dbResolvedPath = ':memory:';
    return memDb;
  } catch (err) {
    dbBackend = 'memory-fallback';
    dbResolvedPath = ':memory:';
    dbFallbackReason = err instanceof Error ? err.message : 'SQLite :memory: fallback failed';
    return new MemoryDbFallback();
  }
}

export function getDb(): SqliteDbLike {
  if (dbInstance) return dbInstance;
  const db = openSqliteOrFallback();
  // Additive local SQLite upgrades for installations created before inbox enhancements.
  for (const statement of [
    "ALTER TABLE admin_contact_messages ADD COLUMN subject TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE admin_contact_messages ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'",
    "ALTER TABLE admin_contact_messages ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE admin_contact_messages ADD COLUMN internal_notes TEXT NOT NULL DEFAULT '[]'",
  ]) {
    try { db.exec(statement); } catch { /* Column already exists or memory fallback is active. */ }
  }

  // Initialize structural site settings (real public NOVA Tools configuration) if empty
  const existingSettings = db.prepare('SELECT COUNT(*) as count FROM admin_settings').get() as { count: number };
  if (existingSettings.count === 0) {
    const now = new Date().toISOString();
    const initialSiteSettings = {
      siteName: 'NOVA Tools',
      siteDescription:
        'Explore 331 free browser-based tools across 13 suites, plus 44 practical guides for PDFs, images, text, data and development. No signup required.',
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
    db.prepare('INSERT INTO admin_settings (key, value, is_public, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      'site_config',
      JSON.stringify(initialSiteSettings),
      1,
      'system-init',
      now
    );
  }

  dbInstance = db;
  return db;
}

export function getDbDiagnostics() {
  getDb();
  const isServerless = process.env.VERCEL === '1'
    || Boolean(process.env.VERCEL_ENV)
    || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
  return {
    // Credentials alone do not mean this process is using Supabase storage.
    backend: dbBackend,
    supabaseConfigured: isSupabaseServerConfigured(),
    // A memory store is always memory, even when running in a serverless process.
    persistence: dbResolvedPath === ':memory:'
      ? 'memory'
      : isServerless ? 'ephemeral-serverless-filesystem' : 'local-file',
    sqliteMode: dbBackend,
    sqlitePath: dbResolvedPath === ':memory:' ? ':memory:' : path.basename(dbResolvedPath),
    fallbackReason: dbFallbackReason,
    ready: true,
  };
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
    signal: init.signal || AbortSignal.timeout(12000),
  });
}
