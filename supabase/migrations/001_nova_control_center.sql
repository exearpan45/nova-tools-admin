-- NOVA Control Center — Additive, Versioned Database Migration (001)
-- Target: Existing NOVA Tools Supabase PostgreSQL instance
-- Safety: Strictly additive; preserves all existing tool_ratings / auth tables.

-- Helper function: strict owner verification via JWT email claim
CREATE OR REPLACE FUNCTION public.is_nova_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT COALESCE(
    lower(auth.jwt() ->> 'email') = 'exe.arpan45@gmail.com'
    AND (auth.jwt() -> 'user_metadata' ->> 'email_verified')::boolean IS NOT FALSE,
    false
  );
$$;

-- 1. Website & Admin Persistent Settings
CREATE TABLE IF NOT EXISTS public.admin_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT false,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Category Management Overrides & Ordering
CREATE TABLE IF NOT EXISTS public.admin_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT 'Layers',
  accent_color TEXT NOT NULL DEFAULT '#6366f1',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT true,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Tool Registry Staged Overrides / Status Flags (complements GitHub source)
CREATE TABLE IF NOT EXISTS public.admin_tool_overrides (
  tool_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'archived')),
  is_visible BOOLEAN NOT NULL DEFAULT true,
  featured BOOLEAN NOT NULL DEFAULT false,
  pending_patch JSONB,
  last_synced_sha TEXT,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Content Management System (Announcements, Changelog, Guides, Pages)
CREATE TABLE IF NOT EXISTS public.admin_content (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL DEFAULT 'announcement' CHECK (content_type IN ('announcement', 'changelog', 'page', 'guide')),
  body TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'unpublished')),
  featured BOOLEAN NOT NULL DEFAULT false,
  author TEXT NOT NULL,
  published_commit_sha TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.admin_content_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES public.admin_content(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  editor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_content_revisions_content_id
  ON public.admin_content_revisions(content_id, revision_number DESC);

-- 5. Contact Inbox & Replies
CREATE TABLE IF NOT EXISTS public.admin_contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'archived')),
  delivery_status TEXT NOT NULL DEFAULT 'received',
  replied_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_contact_messages_status
  ON public.admin_contact_messages(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_message_replies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.admin_contact_messages(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sent_by TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_message_id TEXT,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('sent', 'failed', 'queued')),
  error_detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Ratings Moderation Actions (preserves underlying rating rows intact)
CREATE TABLE IF NOT EXISTS public.admin_moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL DEFAULT 'rating_feedback',
  target_id TEXT NOT NULL,
  tool_slug TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('flagged', 'hidden', 'restored', 'reviewed')),
  reason TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_moderation_slug
  ON public.admin_moderation_actions(tool_slug, created_at DESC);

-- 7. Security & Administrative Audit Logs
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('success', 'denied', 'failed')),
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON public.admin_audit_logs(created_at DESC);

-- 8. Real Administrative Notifications
CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'error')),
  related_type TEXT,
  related_id TEXT,
  status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_notifications_status
  ON public.admin_notifications(status, created_at DESC);

-- 9. Integration Synchronization Records
CREATE TABLE IF NOT EXISTS public.admin_integrations (
  provider TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  last_checked_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- Row Level Security: Strictly Enabled & Owner-Only
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_tool_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_content_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_message_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_moderation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_integrations ENABLE ROW LEVEL SECURITY;

-- Owner-only RLS policies
CREATE POLICY owner_all_admin_settings ON public.admin_settings FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_categories ON public.admin_categories FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_tool_overrides ON public.admin_tool_overrides FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_content ON public.admin_content FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_content_revisions ON public.admin_content_revisions FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_contact_messages ON public.admin_contact_messages FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_message_replies ON public.admin_message_replies FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_moderation_actions ON public.admin_moderation_actions FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_audit_logs ON public.admin_audit_logs FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_notifications ON public.admin_notifications FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
CREATE POLICY owner_all_admin_integrations ON public.admin_integrations FOR ALL USING (public.is_nova_owner()) WITH CHECK (public.is_nova_owner());
