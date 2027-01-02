-- A record archived while in review could still be signed, and a signed record
-- can't be changed, so it could never be restored. Archiving now waits until the
-- review ends or is withdrawn. Submitting already refuses an archived record.
CREATE FUNCTION internal.guard_archive_in_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM api.review_submissions s
     WHERE s.record_id = NEW.id AND s.state = 'submitted'
  ) THEN
    RAISE EXCEPTION 'It is in review. Withdraw it first.' USING ERRCODE = 'SB157';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION internal.guard_archive_in_review() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.guard_archive_in_review() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER guard_archive_in_review BEFORE UPDATE OF archived_at ON api.records
  FOR EACH ROW WHEN (OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL)
  EXECUTE FUNCTION internal.guard_archive_in_review();
--> statement-breakpoint
-- Retention archives in one go, so a record in review is not due until it is out.
CREATE OR REPLACE FUNCTION api.retention_due(p_kind text DEFAULT NULL::text)
 RETURNS TABLE(record_id uuid, identifier text, title text, kind text, project_id uuid, last_changed timestamp with time zone, keep_months integer, due_since timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
BEGIN
  IF v_workspace_id IS NULL OR NOT api.has_settings_access(v_workspace_id, 'general', 'view') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  RETURN QUERY
  SELECT r.id, r.identifier, r.title, r.kind, r.project_id, r.updated_at, u.keep_months,
         r.updated_at + make_interval(months => u.keep_months)
    FROM api.records r
    JOIN api.retention_rules u ON u.workspace_id = r.workspace_id AND u.kind = r.kind
   WHERE r.workspace_id = v_workspace_id
     AND (p_kind IS NULL OR r.kind = p_kind)
     AND r.archived_at IS NULL AND r.deleted_at IS NULL
     AND r.updated_at + make_interval(months => u.keep_months) < now()
     AND internal.record_hold_name(r.workspace_id, r.id, r.project_id, r.kind) IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM api.review_submissions s
        WHERE s.record_id = r.id AND s.state = 'submitted')
   ORDER BY r.updated_at, r.identifier;
END $function$;
