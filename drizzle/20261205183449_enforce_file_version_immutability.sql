CREATE OR REPLACE FUNCTION api.register_file_version(
  p_file_id uuid,
  p_display_name text,
  p_storage_key text,
  p_media_type text,
  p_byte_size bigint,
  p_checksum text
) RETURNS api.file_objects
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_previous api.file_objects;
  v_next integer;
  v_retention integer;
  v_row api.file_objects;
BEGIN
  SELECT * INTO v_previous FROM api.file_objects WHERE id = p_file_id FOR UPDATE;
  IF v_previous.id IS NULL OR v_previous.workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'file not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF NOT api.is_workspace_writer(v_previous.workspace_id) THEN
    RAISE EXCEPTION 'capability required: workspace write' USING ERRCODE = '42501';
  END IF;
  IF NOT internal.can_access_object('record', v_previous.record_id, 'edit') THEN
    RAISE EXCEPTION 'record edit authority required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM api.records r
     WHERE r.id = v_previous.record_id
       AND r.locked_at IS NULL
       AND r.archived_at IS NULL
       AND r.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'record is locked, archived, or deleted' USING ERRCODE = 'SB011';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM api.blocks b
      JOIN api.records r ON r.id = b.record_id
     WHERE b.type = 'file'
       AND b.payload->>'fileRecordId' = v_previous.record_id::text
       AND (r.locked_at IS NOT NULL OR r.archived_at IS NOT NULL OR r.deleted_at IS NOT NULL)
  ) OR EXISTS (
    SELECT 1
      FROM api.record_links rl
      JOIN api.records r ON r.id = rl.source_record_id
     WHERE rl.target_record_id = v_previous.record_id
       AND (r.locked_at IS NOT NULL OR r.archived_at IS NOT NULL OR r.deleted_at IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'a referencing record is locked, archived, or deleted' USING ERRCODE = 'SB011';
  END IF;
  IF p_storage_key IS NULL OR p_display_name IS NULL OR p_media_type IS NULL
     OR p_byte_size IS NULL OR p_checksum IS NULL THEN
    RAISE EXCEPTION 'a new version needs its name, storage key, media type, size and checksum'
      USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(max(version), 0) + 1 INTO v_next
    FROM api.file_objects
   WHERE record_id = v_previous.record_id
     AND (id = v_previous.id OR previous_version_id = v_previous.id);
  SELECT audit_retention_days INTO v_retention
    FROM api.workspace_settings WHERE workspace_id = v_previous.workspace_id;

  INSERT INTO api.file_objects(
    workspace_id, record_id, storage_key, display_name, media_type, byte_size,
    checksum, checksum_algorithm, status, storage_backend, version,
    previous_version_id, retention_until, created_by_user_id)
  VALUES (
    v_previous.workspace_id, v_previous.record_id, p_storage_key, p_display_name,
    p_media_type, p_byte_size, p_checksum, 'sha256', 'active',
    v_previous.storage_backend, v_next, v_previous.id,
    now() + make_interval(days => coalesce(v_retention, 2555)), api.current_user_id())
  RETURNING * INTO v_row;

  PERFORM internal.emit_change_event(v_previous.workspace_id, 'file', v_row.id, 'update',
    v_previous.record_id, NULL,
    jsonb_build_object('effect', 'new_version', 'version', v_next,
      'previousVersionId', v_previous.id));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.register_file_version(p_file_id uuid, p_display_name text, p_storage_key text, p_media_type text, p_byte_size bigint, p_checksum text) OWNER TO migrator;
