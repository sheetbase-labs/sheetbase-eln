-- A number column in a notebook sheet accepts a result at a limit: a sign then a
-- number or a label, such as '<0.5', '>100' or '<LOD'. It is stored as that text,
-- exactly as typed. internal.sheet_number_text_matches is the one place that says
-- which text a number column accepts, so this is where it is added.

CREATE OR REPLACE FUNCTION internal.sheet_number_text_matches(p_type text, p_text text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
BEGIN
  IF p_text IS NULL THEN RETURN false; END IF;
  -- A result at a limit, with a number or with a label alone.
  IF p_text ~ '^[<>]([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$' THEN
    IF p_type='integer' AND p_text !~ '^[<>][0-9]{1,15}$' THEN RETURN false; END IF;
    PERFORM substr(p_text,2)::double precision;
    RETURN p_type IN ('integer','decimal');
  END IF;
  IF p_text ~ '^[<>][A-Za-z][A-Za-z0-9-]{0,11}$' THEN RETURN p_type IN ('integer','decimal'); END IF;
  IF p_type='integer' THEN
    RETURN p_text ~ '^-?[0-9]{1,15}$';
  ELSIF p_type='decimal' THEN
    IF p_text !~ '^-?([0-9]+\.?[0-9]*|\.[0-9]+)$' THEN RETURN false; END IF;
    PERFORM p_text::double precision;
    RETURN true;
  END IF;
  RETURN false;
EXCEPTION WHEN others THEN RETURN false;
END $$;

--> statement-breakpoint
-- Promoting a column to a dataset turns number text into a number; a result at a
-- limit is left as it is so the dataset's own check can refuse it with a message.
CREATE OR REPLACE FUNCTION api.apply_column_promotion(p_promotion_id uuid, p_idempotency_key uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_promotion api.column_promotions;
  v_approval api.approval_requests;
  v_instance api.sheet_instances;
  v_preview jsonb;
  v_materialized jsonb;
  v_output api.datasets;
  v_snapshot api.dataset_versions;
  v_batch jsonb;
  v_rows jsonb;
  v_result jsonb;
BEGIN
  SELECT * INTO v_promotion FROM api.column_promotions WHERE id = p_promotion_id FOR UPDATE;
  IF v_promotion.id IS NULL
     OR v_promotion.workspace_id IS DISTINCT FROM api.current_workspace_id() THEN
    RAISE EXCEPTION 'Unknown promotion' USING ERRCODE = '22023';
  END IF;
  IF v_promotion.state <> 'pending' THEN
    RAISE EXCEPTION 'This promotion is already settled' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_instance FROM api.sheet_instances WHERE id = v_promotion.sheet_instance_id FOR UPDATE;
  PERFORM internal.assert_object_access('instance', v_promotion.sheet_instance_id, 'edit');
  PERFORM api.require_capability(v_promotion.workspace_id, 'schema.edit');

  SELECT * INTO v_approval FROM api.approval_requests WHERE id = v_promotion.approval_request_id;
  IF v_approval.id IS NULL OR v_approval.state = 'pending' THEN
    RAISE EXCEPTION 'This promotion has not been decided' USING ERRCODE = 'SB086';
  END IF;

  IF v_approval.state <> 'approved' THEN
    -- Returned or withdrawn: the reason is recorded and nothing moves.
    UPDATE api.column_promotions
       SET state = CASE WHEN v_approval.state = 'withdrawn' THEN 'withdrawn' ELSE 'returned' END,
           decided_at = now(),
           reason = coalesce(nullif(btrim(coalesce(v_approval.decision_reason, '')), ''), reason),
           updated_at = now()
     WHERE id = v_promotion.id
    RETURNING * INTO v_promotion;
    RETURN jsonb_build_object(
      'ok', true,
      'state', v_promotion.state,
      'applied', false,
      'reason', v_promotion.reason
    );
  END IF;

  IF v_promotion.target <> 'dataset_schema' OR v_promotion.schema_version_id IS NULL THEN
    RAISE EXCEPTION 'Only a Dataset Schema promotion can be applied' USING ERRCODE = '22023';
  END IF;

  -- The preview and its digest are the canonical materialization contract; passing the
  -- digest is what stops a stale preview from writing a snapshot of data that moved.
  -- SHEET-02.2: a Sheet with no dataset composition cannot be materialized, so its
  -- own local values become a new dataset instead.
  IF jsonb_array_length(coalesce(v_instance.state->'bindings','[]'::jsonb)) = 0 THEN
    INSERT INTO api.datasets(workspace_id, schema_version_id, name, created_by_user_id)
    VALUES (v_instance.workspace_id, v_promotion.schema_version_id,
            btrim(coalesce(v_instance.name,'Promoted column')), api.current_user_id())
    RETURNING * INTO v_output;

    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'operation','create',
             'rowId',gen_random_uuid(),
             'values',jsonb_build_object(v_promotion.field_id::text,
               CASE WHEN jsonb_typeof(cell.value)='string' AND internal.sheet_number_text_matches('decimal',cell.value#>>'{}')
                    AND (cell.value#>>'{}') !~ '^[<>]'
                    THEN to_jsonb((cell.value#>>'{}')::numeric) ELSE cell.value END)
           )), '[]'::jsonb) INTO v_rows
      FROM jsonb_each(coalesce(v_instance.state->'localValues','{}'::jsonb)) row_item,
           LATERAL jsonb_each(row_item.value) cell
     WHERE cell.key = v_promotion.field_id::text;

    IF jsonb_array_length(v_rows) > 0 THEN
      SELECT api.commit_dataset_row_batch(
        v_output.id, v_output.revision, v_rows,
        'column-promotion:' || p_promotion_id::text
      ) INTO v_batch;
      IF (v_batch->>'ok')::boolean IS NOT TRUE THEN
        RAISE EXCEPTION 'the promoted values failed Dataset validation: %', v_batch
          USING ERRCODE = 'SB089';
      END IF;
    END IF;

    SELECT * INTO v_snapshot FROM api.snapshot_dataset(
      v_output.id, (SELECT revision FROM api.datasets WHERE id = v_output.id),
      'Column promotion output'
    );
    v_materialized := jsonb_build_object(
      'datasetId',v_output.id,'datasetVersionId',v_snapshot.id
    );
  ELSE
  v_preview := api.preview_sheet_materialization(
    v_promotion.sheet_instance_id, v_instance.revision, v_promotion.schema_version_id
  );
  v_materialized := api.materialize_sheet_instance(
    v_promotion.sheet_instance_id,
    v_instance.revision,
    coalesce(v_instance.name, 'Promoted column'),
    v_promotion.schema_version_id,
    v_preview->>'previewDigest',
    p_idempotency_key
  );
  END IF;

  -- The values now live in the dataset, so the column stops being local. Retiring it is
  -- the switch; the materialization above did not change the instance revision.
  PERFORM api.mutate_sheet_instance_local_state(
    v_promotion.sheet_instance_id,
    v_instance.revision,
    p_idempotency_key,
    jsonb_build_array(jsonb_build_object(
      'operation', 'retire',
      'fieldId', v_promotion.field_id
    )),
    '[]'::jsonb,
    '[]'::jsonb
  );

  UPDATE api.column_promotions
     SET state = 'applied', decided_at = now(), updated_at = now()
   WHERE id = v_promotion.id;

  v_result := jsonb_build_object(
    'ok', true,
    'state', 'applied',
    'applied', true,
    'datasetId', v_materialized->>'datasetId',
    'datasetVersionId', v_materialized->>'datasetVersionId'
  );
  RETURN v_result;
END $$;

