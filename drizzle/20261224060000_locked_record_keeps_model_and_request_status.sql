-- A signed record keeps its model version, its status and its properties.
-- Moving a record to a newer model version, deciding a request and moving a
-- sample to another location all rewrite the record itself, and they run with
-- the function owner's rights, so row security does not stop them. A locked
-- record refuses them and changes only through an amendment.

CREATE OR REPLACE FUNCTION api.upgrade_record_model_record(p_record_id uuid, p_version_id uuid, p_expected_metadata_version bigint, p_reason text)
 RETURNS api.records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_record "api"."records";
  v_version "api"."record_model_versions";
  v_row "api"."records";
BEGIN
  SELECT * INTO v_record FROM api.records WHERE id = p_record_id FOR UPDATE;
  IF v_record.id IS NULL OR v_record.workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'Record not found' USING ERRCODE = '42501';
  END IF;
  IF v_record.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  PERFORM api.require_capability(v_record.workspace_id, 'schema.edit');
  IF p_expected_metadata_version IS NULL OR p_expected_metadata_version IS DISTINCT FROM v_record.metadata_version THEN
    RAISE EXCEPTION 'stale Record metadata revision' USING ERRCODE = 'SB001';
  END IF;
  SELECT * INTO v_version FROM api.record_model_versions WHERE id = p_version_id;
  IF v_version.id IS NULL OR v_version.workspace_id IS DISTINCT FROM v_record.workspace_id OR v_version.lifecycle <> 'published' THEN
    RAISE EXCEPTION 'published Record Model version not found' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.record_model_versions pinned
                  WHERE pinned.id = v_record.model_version_id AND pinned.model_id = v_version.model_id) THEN
    RAISE EXCEPTION 'version does not belong to the Record model' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'an upgrade reason is required' USING ERRCODE = '22023';
  END IF;
  IF v_record.model_version_id=v_version.id THEN RETURN v_record; END IF;
  IF EXISTS(SELECT 1 FROM api.record_model_versions old_version WHERE old_version.id=v_record.model_version_id AND old_version.version>=v_version.version) THEN
    RAISE EXCEPTION 'Record Model versions cannot move backwards' USING ERRCODE='SB071';
  END IF;
  IF EXISTS (
    SELECT 1 FROM api.record_model_versions old_version
    CROSS JOIN LATERAL jsonb_array_elements(old_version.definition->'fields') old_field
    LEFT JOIN LATERAL (SELECT f FROM jsonb_array_elements(v_version.definition->'fields') f
      WHERE f->>'id'=old_field->>'id') target ON true
    WHERE old_version.id=v_record.model_version_id AND v_record.custom_fields ? (old_field->>'field_name')
      AND (target.f IS NULL OR old_field->>'field_name' IS DISTINCT FROM target.f->>'field_name'
        OR old_field->>'logical_type' IS DISTINCT FROM target.f->>'logical_type'
        OR old_field->'quantity' IS DISTINCT FROM target.f->'quantity'
        OR old_field->'relationship' IS DISTINCT FROM target.f->'relationship'
        OR (old_field->>'logical_type'='category' AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(coalesce(old_field->'options','[]'::jsonb)) old_option
          WHERE old_option->>'key'=v_record.custom_fields->>(old_field->>'field_name')
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(coalesce(target.f->'options','[]'::jsonb)) new_option
              WHERE new_option->>'key'=old_option->>'key'
                AND new_option->>'id' IS NOT DISTINCT FROM old_option->>'id'
                AND new_option->>'label' IS NOT DISTINCT FROM old_option->>'label'
            )
        )))
  ) THEN RAISE EXCEPTION 'upgrade changes stored field meaning; explicit value migration required' USING ERRCODE='SB071'; END IF;
  PERFORM set_config('sheetbase.record_model_upgrade',v_record.id::text,true);
  UPDATE api.records
     SET model_version_id = v_version.id, metadata_version = v_record.metadata_version + 1,
         updated_at = now(), updated_by_user_id = api.current_user_id()
   WHERE id = v_record.id
  RETURNING * INTO v_row;
  PERFORM set_config('sheetbase.record_model_upgrade','',true);
  INSERT INTO api.record_model_version_upgrades(workspace_id, record_id, from_version_id, to_version_id, reason, upgraded_by_user_id)
  VALUES (v_record.workspace_id, v_record.id, v_record.model_version_id, v_version.id, btrim(p_reason), api.current_user_id());
  PERFORM internal.emit_change_event(v_record.workspace_id, 'record', v_record.id, 'update', v_record.id, v_record.project_id,
    jsonb_build_object('effect', 'model_version_upgrade', 'modelVersionId', v_version.id, 'reason', btrim(p_reason)));
  RETURN v_row;
END $function$;

CREATE OR REPLACE FUNCTION api.decide_request(p_record_id uuid, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS api.records
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_user text := api.current_user_id();
  v_record api.records;
  v_requester text;
  v_workflow jsonb;
  v_target text := p_decision;
  v_category text;
BEGIN
  IF v_workspace_id IS NULL OR api.has_capability(v_workspace_id, 'work.records') IS NOT TRUE THEN
    RAISE EXCEPTION 'not permitted: needs work.records' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('accepted', 'declined', 'completed') THEN
    RAISE EXCEPTION 'a request is accepted, declined or completed' USING ERRCODE = '22023';
  END IF;
  SELECT r.* INTO v_record FROM api.records r
   WHERE r.id = p_record_id AND r.workspace_id = v_workspace_id AND r.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM api.request_forms f WHERE f.workspace_id = r.workspace_id AND f.model_key = r.kind)
   FOR UPDATE;
  IF v_record.id IS NULL THEN
    RAISE EXCEPTION 'request not found' USING ERRCODE = 'SB036';
  END IF;
  IF v_record.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  IF NOT internal.is_request_handler(v_workspace_id, v_record.kind, v_user) THEN
    RAISE EXCEPTION 'only the people who handle these requests can decide them' USING ERRCODE = '42501';
  END IF;
  v_workflow := internal.resolve_record_workflow(v_workspace_id, v_record.kind);
  IF v_workflow ->> 'source' = 'built_in' THEN
    IF v_record.status NOT IN ('requested', 'accepted')
       OR (v_record.status = 'accepted' AND p_decision = 'accepted') THEN
      RAISE EXCEPTION 'this request is already %', v_record.status USING ERRCODE = '22023';
    END IF;
  ELSE
    -- The lab's own workflow: a request is open until it is done or cancelled,
    -- and a decision moves it to the first status of its category.
    IF NOT internal.status_is(v_workspace_id, v_record.kind, v_record.status, ARRAY['not_started', 'active', 'in_review'], ARRAY['requested', 'accepted'])
       OR (p_decision = 'accepted' AND NOT internal.status_is(v_workspace_id, v_record.kind, v_record.status, ARRAY['not_started'], ARRAY['requested'])) THEN
      RAISE EXCEPTION 'this request is already %', v_record.status USING ERRCODE = '22023';
    END IF;
    v_category := CASE p_decision WHEN 'accepted' THEN 'active' WHEN 'declined' THEN 'cancelled' ELSE 'done' END;
    IF v_category = 'done' AND (v_workflow ->> 'needsReview')::boolean THEN
      RAISE EXCEPTION 'this workflow finishes records through review; send the record for review' USING ERRCODE = 'SB116';
    END IF;
    SELECT s ->> 'key' INTO v_target
      FROM jsonb_array_elements(v_workflow -> 'statuses') s
     WHERE s ->> 'category' = v_category AND s ->> 'setBy' IS NULL
     ORDER BY (s ->> 'position')::int
     LIMIT 1;
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'this request''s workflow has no % status to move it to', replace(v_category, '_', ' ') USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE api.records
     SET status = v_target,
         metadata_version = metadata_version + 1,
         updated_at = now(), updated_by_user_id = v_user
   WHERE id = v_record.id
  RETURNING * INTO v_record;
  INSERT INTO api.request_details (record_id, workspace_id, decided_by, decided_at, decision_note)
  VALUES (v_record.id, v_workspace_id, v_user, now(), nullif(btrim(p_note), ''))
  ON CONFLICT (record_id) DO UPDATE
     SET decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
         decision_note = EXCLUDED.decision_note;
  v_requester := v_record.created_by_user_id;
  PERFORM internal.notify_request(v_record, v_requester,
    'Request ' || v_record.identifier || ' ' || p_decision,
    coalesce(api.workspace_member_label(v_user), 'A colleague') || ' ' || p_decision || ' your request: ' || v_record.title);
  RETURN v_record;
END $function$;
