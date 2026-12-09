-- NOVA Control Center — Contact Inbox enhancements (002)
-- Additive only: existing messages, replies, authentication and ratings are preserved.
ALTER TABLE public.admin_contact_messages
  ADD COLUMN IF NOT EXISTS subject TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS internal_notes JSONB NOT NULL DEFAULT '[]'::JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admin_contact_messages_priority_check'
      AND conrelid = 'public.admin_contact_messages'::regclass
  ) THEN
    ALTER TABLE public.admin_contact_messages
      ADD CONSTRAINT admin_contact_messages_priority_check
      CHECK (priority IN ('low', 'normal', 'high', 'urgent'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_admin_contact_messages_priority_created
  ON public.admin_contact_messages(priority, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_contact_messages_category_created
  ON public.admin_contact_messages(category, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_contact_messages TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_settings TO service_role;
