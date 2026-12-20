-- Keep internal trigger/event-trigger functions out of the public Data API.
-- Existing triggers continue to invoke these functions; clients cannot call them as RPCs.
REVOKE EXECUTE ON FUNCTION public.nova_emit_admin_activity_notification() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.nova_emit_admin_delete_notification() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
