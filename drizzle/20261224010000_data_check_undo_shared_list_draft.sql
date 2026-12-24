-- Undoing a shared list on a field of a record type the lab made compared the
-- list with the published version, but the fix lives in a draft. The check now
-- reads the latest version, draft or published.

CREATE FUNCTION internal.data_check_field_source_latest(p_field_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(
    (SELECT f -> 'category_source'
       FROM (SELECT DISTINCT ON (v.model_id) v.definition
               FROM api.record_model_versions v
               JOIN api.record_field_definitions d ON d.id = p_field_id
               JOIN api.record_models m ON m.id = v.model_id AND m.workspace_id = d.workspace_id AND m.key = d.kind
              ORDER BY v.model_id, v.version DESC) l
      CROSS JOIN LATERAL jsonb_array_elements(l.definition -> 'fields') f
      WHERE f ->> 'id' = p_field_id::text LIMIT 1),
    (SELECT d.category_source FROM api.record_field_definitions d WHERE d.id = p_field_id))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_field_source_latest(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_field_source_latest(uuid) FROM PUBLIC;
--> statement-breakpoint



CREATE OR REPLACE FUNCTION api.undo_data_check_fix(p_fix_id uuid) RETURNS api.data_check_fixes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.data_check_fixes;
  v_field api.record_field_definitions;
  v_now internal.data_check_field;
  v_col internal.data_check_dataset_field;
  v_claims jsonb := api.claim_probe();
  v_version integer;
  v_link_id uuid;
  v_label text;
  v_kind text;
  v_cur jsonb;
  v_share jsonb;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_row FROM api.data_check_fixes WHERE id = p_fix_id AND workspace_id = v_ws FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'fix not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_row.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'this fix was already undone' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_field FROM api.record_field_definitions WHERE id = v_row.subject_id AND workspace_id = v_ws FOR UPDATE;
  IF v_field.id IS NOT NULL THEN
    SELECT * INTO v_now FROM internal.data_check_fields(v_ws) f WHERE f.id = v_row.subject_id;
    v_label := v_field.label; v_kind := v_field.kind;
  ELSE
    SELECT * INTO v_col FROM internal.data_check_dataset_fields(v_ws) f WHERE f.field_id = v_row.subject_id;
    v_label := v_col.label; v_kind := v_col.schema_key;
  END IF;
  IF v_field.id IS NULL AND v_col.field_id IS NULL OR v_field.id IS NOT NULL AND v_now.id IS NULL THEN
    RAISE EXCEPTION 'the field is gone, so there is nothing to undo' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.check_key = 'share_choices' THEN
    v_share := v_row.after -> 'share';
    IF v_share ->> 'mode' = 'new_field' THEN
      v_link_id := (v_share ->> 'field_id')::uuid;
      IF NOT EXISTS (SELECT 1 FROM internal.data_check_fields(v_ws) g WHERE g.id = v_link_id)
         AND NOT EXISTS (SELECT 1 FROM api.record_model_versions m JOIN api.record_models rm ON rm.id = m.model_id
                          WHERE rm.workspace_id = v_ws AND rm.key = v_field.kind
                            AND m.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('id', v_link_id))) THEN
        RAISE EXCEPTION 'the list field is gone, so there is nothing to undo' USING ERRCODE = '22023';
      END IF;
      -- Only the values this fix filled in are taken out again.
      UPDATE api.records r SET custom_fields = r.custom_fields - (v_share ->> 'field_name')
       WHERE r.workspace_id = v_ws AND r.kind = v_field.kind
         AND r.id::text IN (SELECT jsonb_array_elements_text(v_share -> 'copied_ids'));
      v_version := internal.data_check_remove_link_field(v_ws, v_field.kind, v_link_id, 'Data check: undo the list added to ' || v_label);
    ELSE
      IF internal.data_check_field_source_latest(v_field.id) ->> 'vocabularyId' IS DISTINCT FROM v_share ->> 'list_id' THEN
        RAISE EXCEPTION 'the choices source was changed since, so it was left as it is' USING ERRCODE = '22023';
      END IF;
      v_version := internal.data_check_write_field(v_field,
        jsonb_build_object('category_source', coalesce(v_row.before -> 'category_source', jsonb_build_object('kind', 'embedded'))),
        'Data check: undo the shared list on ' || v_label);
    END IF;
  ELSIF v_row.check_key = 'text_should_link' THEN
    v_link_id := (v_row.after -> 'link' ->> 'field_id')::uuid;
    IF v_field.id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM internal.data_check_fields(v_ws) g WHERE g.id = v_link_id)
         AND NOT EXISTS (SELECT 1 FROM api.record_model_versions m JOIN api.record_models rm ON rm.id = m.model_id
                          WHERE rm.workspace_id = v_ws AND rm.key = v_field.kind
                            AND m.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('id', v_link_id))) THEN
        RAISE EXCEPTION 'the link field is gone, so there is nothing to undo' USING ERRCODE = '22023';
      END IF;
      v_version := internal.data_check_remove_link_field(v_ws, v_field.kind, v_link_id, 'Data check: undo the link added to ' || v_label);
    ELSE
      v_version := internal.data_check_write_dataset_column(v_col.schema_id, v_col.field_id, jsonb_build_object('remove_link', jsonb_build_object(
        'field_id', v_link_id,
        'retire', EXISTS (SELECT 1 FROM api.dataset_schema_version_fields f
                           JOIN api.dataset_schema_versions v ON v.id = f.schema_version_id
                          WHERE v.schema_id = v_col.schema_id AND v.lifecycle <> 'draft' AND f.field_id = v_link_id))));
    END IF;
  ELSE
    IF v_col.field_id IS NOT NULL THEN
      v_cur := CASE v_row.check_key WHEN 'unit_in_name' THEN v_col.latest_quantity ELSE to_jsonb(v_col.latest_description) END;
      IF v_cur IS DISTINCT FROM (CASE v_row.check_key WHEN 'unit_in_name' THEN v_row.after -> 'quantity' ELSE v_row.after -> 'description' END) THEN
        RAISE EXCEPTION 'the % was changed since, so it was left as it is', CASE v_row.check_key WHEN 'unit_in_name' THEN 'unit' ELSE 'description' END
          USING ERRCODE = '22023';
      END IF;
      v_version := internal.data_check_write_dataset_column(v_col.schema_id, v_col.field_id, v_row.before);
    ELSE
      IF v_row.check_key = 'unit_in_name' THEN
        IF v_now.latest_unit IS DISTINCT FROM v_row.after -> 'unit' THEN
          RAISE EXCEPTION 'the unit was changed since, so it was left as it is' USING ERRCODE = '22023';
        END IF;
      ELSE
        IF v_now.latest_description IS DISTINCT FROM v_row.after ->> 'description' THEN
          RAISE EXCEPTION 'the description was changed since, so it was left as it is' USING ERRCODE = '22023';
        END IF;
      END IF;
      v_version := internal.data_check_write_field(v_field, v_row.before, 'Data check: undo the fix to ' || v_label);
    END IF;
  END IF;

  UPDATE api.data_check_fixes SET undone_at = now(), undone_by_user_id = v_claims->>'sub'
   WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'data_check_fix', v_row.id, 'update', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('model_key', v_kind, 'field_label', v_label));
  RETURN v_row;
END $$;
