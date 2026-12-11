-- New notebook sheets were all called "Notebook sheet". Number them per notebook instead.
CREATE OR REPLACE FUNCTION api.insert_sheet_instance_block(p_record_id uuid, p_after_block_id uuid DEFAULT NULL::uuid, p_expected_structure_version integer DEFAULT NULL::integer, p_instance_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  rec api.records;
  instance api.sheet_instances;
  created boolean := false;
  inserted jsonb;
BEGIN
  SELECT * INTO rec FROM api.records WHERE id = p_record_id FOR UPDATE;
  IF rec.id IS NULL THEN
    RAISE EXCEPTION 'record not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF rec.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  IF p_expected_structure_version IS NOT NULL
     AND rec.structure_version <> p_expected_structure_version THEN
    RAISE EXCEPTION 'structure version mismatch: expected %, got %',
      p_expected_structure_version, rec.structure_version USING ERRCODE = 'SB001';
  END IF;

  IF p_instance_id IS NULL THEN
    instance := api.create_sheet_instance(
      rec.workspace_id,
      'Sheet ' || (
        SELECT count(*) + 1 FROM api.sheet_instances si
        WHERE si.notebook_record_id = rec.id
      )::text,
      NULL,
      NULL,
      rec.project_id,
      rec.id,
      internal.ad_hoc_sheet_instance_state()
    );
    created := true;
  ELSE
    SELECT * INTO instance FROM api.sheet_instances WHERE id = p_instance_id;
    IF instance.id IS NULL THEN
      RAISE EXCEPTION 'Sheet Instance not found' USING ERRCODE = '42501';
    END IF;
    IF instance.workspace_id IS DISTINCT FROM rec.workspace_id THEN
      RAISE EXCEPTION 'Sheet Instance belongs to another workspace' USING ERRCODE = '42501';
    END IF;
  END IF;

  BEGIN
    inserted := api.insert_block(
      p_record_id,
      'sheet',
      jsonb_build_object('instanceId', instance.id),
      1,
      p_after_block_id,
      p_expected_structure_version
    );
  EXCEPTION WHEN OTHERS THEN
    IF created THEN
      PERFORM api.archive_sheet_instance(instance.id, instance.revision);
    END IF;
    RAISE;
  END;

  RETURN jsonb_build_object(
    'block', inserted->'block',
    'instance', to_jsonb(instance),
    'structure_version', (inserted->>'structure_version')::int
  );
END
$$;
