-- A file can be renamed. The name is what people see on the Files tab and in
-- search; the bytes, checksum, version and evidence stay as they were.
--
-- 1. `rename_file`: change a file's name, as someone who may edit the record it
--    belongs to. The file record's title follows, so lists and search agree.
-- 2. The file change event says `effect: renamed` when only the name changed,
--    so `file.renamed` is told apart from `file.version.added`.
-- 3. `file.renamed` can start a pipeline and be sent to a webhook.
-- 4. The pipeline step action, as src/features/notebook/operations.ts declares it.
CREATE FUNCTION api.rename_file(p_file_id uuid, p_expected_version integer, p_display_name text)
 RETURNS api.file_objects
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
DECLARE
  v_row api.file_objects;
  v_name text := btrim(coalesce(p_display_name, ''));
BEGIN
  SELECT * INTO v_row FROM api.file_objects WHERE id = p_file_id FOR UPDATE;
  IF v_row.id IS NULL OR v_row.workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'file not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF NOT api.is_workspace_writer(v_row.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  IF NOT internal.can_access_object('record', v_row.record_id, 'edit') THEN
    RAISE EXCEPTION 'record edit authority required' USING ERRCODE = '42501';
  END IF;
  IF v_row.version <> p_expected_version THEN
    RAISE EXCEPTION 'file version mismatch: expected %, got %',
      p_expected_version, v_row.version USING ERRCODE = 'SB001';
  END IF;
  IF v_name = '' OR length(v_name) > 255 OR v_name ~ '[/\\]' THEN
    RAISE EXCEPTION 'a file name is 1 to 255 characters with no slashes' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM api.records r
     WHERE r.id = v_row.record_id
       AND r.locked_at IS NULL
       AND r.archived_at IS NULL
       AND r.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'record is locked, archived, or deleted' USING ERRCODE = 'SB011';
  END IF;
  IF v_name IS NOT DISTINCT FROM v_row.display_name THEN
    RETURN v_row;
  END IF;
  UPDATE api.file_objects
     SET display_name = v_name,
         updated_by_user_id = api.current_user_id(),
         updated_at = clock_timestamp()
   WHERE id = p_file_id
   RETURNING * INTO v_row;
  UPDATE api.records
     SET title = v_name, updated_at = clock_timestamp()
   WHERE id = v_row.record_id AND kind = 'file';
  RETURN v_row;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.rename_file(uuid, integer, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.rename_file(uuid, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.rename_file(uuid, integer, text) TO authenticated;
--> statement-breakpoint
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef('internal.trg_change_event_file_objects()'::regprocedure) INTO v_def;
  IF position('''statusReason'', NEW.status_reason,' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for internal.trg_change_event_file_objects';
  END IF;
  v_def := replace(v_def, '''statusReason'', NEW.status_reason,',
    '''statusReason'', NEW.status_reason,
      ''effect'', CASE WHEN OLD.display_name IS DISTINCT FROM NEW.display_name
                        AND OLD.status = NEW.status
                        AND OLD.storage_key = NEW.storage_key
                        AND OLD.checksum IS NOT DISTINCT FROM NEW.checksum
                        AND OLD.byte_size = NEW.byte_size
                   THEN ''renamed'' END,');
  EXECUTE v_def;
END $$;
--> statement-breakpoint
INSERT INTO internal.webhook_event_names (name) VALUES ('file.renamed') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES ('file.renamed') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('rename_file', '{"operation":"rename_file","rpc":"rename_file","label":"Rename a file","description":"Changes a file’s name. The file’s content, checksum and version stay the same. Needs the right to edit the file’s record, and the record must not be locked or archived. Returns the file. Sends `file.renamed`.","arguments":[{"name":"p_file_id","type":"uuid","required":true,"nullable":false},{"name":"p_expected_version","type":"integer","required":true,"nullable":false},{"name":"p_display_name","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
