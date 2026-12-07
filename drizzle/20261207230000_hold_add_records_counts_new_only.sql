-- Adding records to a hold now counts only the records that were not already
-- covered. A record the hold already reaches (named earlier, or inside the
-- hold's project or model) is skipped, so the number returned is the number
-- that actually joined the hold and the caller can say so when it is zero.

CREATE OR REPLACE FUNCTION api.add_records_to_legal_hold(p_hold_id uuid, p_record_ids uuid[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_hold api.legal_holds;
  v_count integer;
BEGIN
  IF v_workspace_id IS NULL OR NOT api.has_settings_access(v_workspace_id, 'general', 'manage') THEN
    RAISE EXCEPTION 'access required' USING ERRCODE = 'SB056';
  END IF;
  SELECT * INTO v_hold FROM api.legal_holds h
   WHERE h.id = p_hold_id AND h.workspace_id = v_workspace_id AND h.released_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hold not found or already released' USING ERRCODE = '22023';
  END IF;
  INSERT INTO api.legal_hold_records (hold_id, workspace_id, record_id, added_by_user_id)
  SELECT p_hold_id, v_workspace_id, r.id, api.current_user_id()
    FROM api.records r
   WHERE r.workspace_id = v_workspace_id AND r.id = ANY (p_record_ids)
     AND NOT ((v_hold.project_id IS NULL AND v_hold.kind IS NULL) IS NOT TRUE
              AND (v_hold.project_id IS NULL OR r.project_id = v_hold.project_id)
              AND (v_hold.kind IS NULL OR r.kind = v_hold.kind))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
