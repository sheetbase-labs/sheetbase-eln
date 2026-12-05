-- Revoke default PUBLIC EXECUTE from api/internal functions that omitted an
-- explicit REVOKE, prevent future migrator-created functions from inheriting
-- PUBLIC EXECUTE, and enforce object view access inside
-- api.list_expiring_materials.

REVOKE ALL ON FUNCTION api.create_inbox_item(uuid, text, text, text, uuid, uuid, timestamp with time zone) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_expiring_materials(uuid, text, integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.quarantine_file(uuid, integer, text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.restore_file(uuid, integer) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_file(uuid, integer, text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.audit_verification_status() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.trg_change_event_pipeline_inbox_item() FROM PUBLIC;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE migrator REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.list_expiring_materials(
  p_workspace_id uuid, p_user_id text, p_days integer DEFAULT 30
) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_count integer;
  v_lines text;
  v_item api.pipeline_inbox_items;
BEGIN
  IF p_workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE = 'SB033';
  END IF;
  IF NOT api.is_workspace_writer(p_workspace_id) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'expiring stock denied' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 365 THEN
    RAISE EXCEPTION 'days must be between 1 and 365' USING ERRCODE = '22023';
  END IF;

  WITH expiring AS (
    SELECT r.identifier, r.title, r.properties->>'lot' AS lot,
           (r.properties->>'expiry')::date AS expiry
      FROM api.records r
     WHERE r.workspace_id = p_workspace_id
       AND r.kind = 'material' AND r.deleted_at IS NULL AND r.archived_at IS NULL
       AND internal.can_access_object('record', r.id, 'view')
       AND coalesce(r.status, '') NOT IN ('quarantined', 'expired', 'consumed', 'depleted')
       AND (r.properties->>'expiry') ~ '^\d{4}-\d{2}-\d{2}$'
       AND (r.properties->>'expiry')::date <= current_date + p_days
     ORDER BY (r.properties->>'expiry')::date, r.identifier
  )
  SELECT count(*),
         string_agg(identifier || ' ' || title || ' (lot ' || coalesce(lot, 'none') || ') expires ' || expiry::text,
                    E'\n')
    INTO v_count, v_lines
    FROM expiring;

  IF v_count = 0 THEN
    RETURN jsonb_build_object('count', 0, 'created', false);
  END IF;

  v_item := api.create_inbox_item(
    p_workspace_id, p_user_id,
    v_count || CASE WHEN v_count = 1 THEN ' material expires' ELSE ' materials expire' END
      || ' within ' || p_days || ' days',
    v_lines);

  RETURN jsonb_build_object('count', v_count, 'created', true, 'inboxItemId', v_item.id);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.list_expiring_materials(uuid, text, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_expiring_materials(uuid, text, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.list_expiring_materials(uuid, text, integer) TO authenticated;
