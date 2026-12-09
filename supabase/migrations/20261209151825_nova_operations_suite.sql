-- NOVA Operations Suite: SLA, customer workflows and support satisfaction.
ALTER TABLE public.admin_contact_messages
  ADD COLUMN IF NOT EXISTS workflow_stage text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS sla_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

UPDATE public.admin_contact_messages
SET workflow_stage = CASE
  WHEN status = 'archived' THEN 'resolved'
  WHEN status = 'read' THEN 'in_progress'
  ELSE 'new'
END
WHERE workflow_stage IS NULL OR workflow_stage = 'new';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'admin_contact_messages_workflow_stage_check'
      AND conrelid = 'public.admin_contact_messages'::regclass
  ) THEN
    ALTER TABLE public.admin_contact_messages
      ADD CONSTRAINT admin_contact_messages_workflow_stage_check
      CHECK (workflow_stage IN ('new', 'in_progress', 'waiting', 'resolved'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS admin_contact_messages_stage_created_idx
  ON public.admin_contact_messages (workflow_stage, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_contact_messages_sla_due_idx
  ON public.admin_contact_messages (sla_due_at)
  WHERE workflow_stage <> 'resolved';

CREATE TABLE IF NOT EXISTS public.admin_support_satisfaction (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.admin_contact_messages(id) ON DELETE CASCADE,
  ticket_id text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  rating smallint,
  feedback text,
  invited_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT admin_support_satisfaction_rating_check
    CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  CONSTRAINT admin_support_satisfaction_feedback_length_check
    CHECK (feedback IS NULL OR char_length(feedback) <= 1000)
);

CREATE INDEX IF NOT EXISTS admin_support_satisfaction_message_idx
  ON public.admin_support_satisfaction (message_id, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_support_satisfaction_submitted_idx
  ON public.admin_support_satisfaction (submitted_at DESC)
  WHERE submitted_at IS NOT NULL;

ALTER TABLE public.admin_support_satisfaction ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_support_satisfaction FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_support_satisfaction TO service_role;
GRANT USAGE ON SCHEMA public TO service_role;
