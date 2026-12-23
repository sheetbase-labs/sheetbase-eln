-- A sheet keeps a number as it was typed. 1.0, 5.00 and 2.50 carry how
-- precisely they were measured, which the number 1, 5 and 2.5 does not, and
-- JSON numbers cannot hold. A number whose typed form is not its plain form is
-- stored as that text; every other number stays a number.
--
-- internal.sheet_number_text_matches is the one place that says which text a
-- number column accepts, so a later kind of value (a result below a detection
-- limit, '<0.5') adds itself here.

CREATE OR REPLACE FUNCTION internal.sheet_number_text_matches(p_type text, p_text text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
BEGIN
  IF p_text IS NULL THEN RETURN false; END IF;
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
CREATE OR REPLACE FUNCTION internal.sheet_local_cell_error(p_workspace_id uuid, p_field jsonb, p_value jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE item jsonb; target_model text;
BEGIN
  IF p_value IS NULL OR p_value='null'::jsonb THEN
    RETURN CASE WHEN (p_field->>'nullable')::boolean OR p_field->'defaultValue'<>'null'::jsonb THEN NULL ELSE 'required_value' END;
  END IF;
  IF p_field->>'cardinality'='many' THEN
    IF jsonb_typeof(p_value)<>'array' OR jsonb_array_length(p_value) NOT BETWEEN 1 AND 1000 THEN RETURN 'invalid_cardinality'; END IF;
  ELSIF jsonb_typeof(p_value)='array' THEN RETURN 'invalid_cardinality'; END IF;
  FOR item IN
    SELECT value FROM jsonb_array_elements(CASE WHEN p_field->>'cardinality'='many' THEN p_value ELSE '[]'::jsonb END)
    UNION ALL SELECT p_value WHERE p_field->>'cardinality'='one'
  LOOP
    -- A number may be kept as it was typed ('1.0', '2.50'), so a decimal or
    -- whole-number cell can hold that text as well as a JSON number.
    IF NOT internal.sheet_definition_scalar_matches(p_field->>'logicalType',item)
       AND NOT (p_field->>'logicalType' IN ('decimal','integer') AND jsonb_typeof(item)='string'
                AND internal.sheet_number_text_matches(p_field->>'logicalType',item#>>'{}'))
    THEN RETURN 'invalid_value'; END IF;
    IF p_field->>'logicalType'='text' AND
       ((p_field->'validation' ? 'minLength' AND length(item#>>'{}')<(p_field->'validation'->>'minLength')::integer)
        OR (p_field->'validation' ? 'maxLength' AND length(item#>>'{}')>(p_field->'validation'->>'maxLength')::integer)
        OR (p_field->'validation' ? 'pattern' AND item#>>'{}' !~ (p_field->'validation'->>'pattern'))) THEN RETURN 'text_validation'; END IF;
    -- A number outside the allowed range is stored and flagged, not refused.
    IF p_field->>'logicalType'='category' AND
       (p_field->'category'->>'kind'<>'embedded' OR NOT EXISTS(
         SELECT 1 FROM jsonb_array_elements(p_field->'category'->'options') option
         WHERE option->>'id'=item#>>'{}' AND option->>'lifecycle'='active')) THEN RETURN 'invalid_category_option'; END IF;
    IF p_field->>'logicalType'='reference' THEN
      target_model:=p_field->'relationship'->'target'->>'modelKey';
      IF p_field->'relationship'->'target'->>'kind'<>'model' OR target_model IS NULL OR NOT internal.record_matches_model((item#>>'{}')::uuid,p_workspace_id,target_model) THEN RETURN 'invalid_reference'; END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END $function$;

--> statement-breakpoint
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

-- Setting a unit for the first time, or typing a text column, keeps the values valid (they are checked below), so it is allowed on a populated column.
CREATE OR REPLACE FUNCTION api.mutate_sheet_instance_local_state(p_instance_id uuid, p_expected_revision bigint, p_retry_token uuid, p_field_changes jsonb, p_rows jsonb, p_cells jsonb)
 RETURNS api.sheet_instances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_variable
DECLARE instance api.sheet_instances; existing_mutation api.sheet_instance_local_mutations;
  actor_user text:=api.current_user_id(); actor_credential uuid:=api.current_credential_id(); digest text; change jsonb; row_item jsonb; cell jsonb;
  state jsonb; fields jsonb; old_field jsonb; new_field jsonb; field_id text; row_key text;
  value jsonb; quantity jsonb; effective jsonb; error_code text; seen_fields text[]:='{}'; seen_rows text[]:='{}';
  seen_cells text[]:='{}'; composition jsonb; result_row jsonb; affected jsonb;
  identity_kind text;
BEGIN
 IF p_instance_id IS NOT NULL THEN PERFORM internal.assert_object_access('instance',p_instance_id,'edit'); END IF;
  SELECT * INTO instance FROM api.sheet_instances WHERE id=p_instance_id FOR UPDATE;
  IF instance.id IS NULL OR NOT api.has_write_actor() OR NOT api.is_workspace_writer(instance.workspace_id) THEN RAISE EXCEPTION 'workspace member required' USING ERRCODE='42501'; END IF;
  IF p_retry_token IS NULL THEN RAISE EXCEPTION 'retry token is required' USING ERRCODE='22023'; END IF;
  digest:=encode(sha256(convert_to(jsonb_build_object('instanceId',p_instance_id,'expectedRevision',p_expected_revision,'fieldChanges',p_field_changes,'rows',p_rows,'cells',p_cells)::text,'UTF8')),'hex');
  SELECT * INTO existing_mutation FROM api.sheet_instance_local_mutations WHERE instance_id=p_instance_id AND retry_token=p_retry_token;
  IF existing_mutation.id IS NOT NULL THEN
    IF existing_mutation.request_digest<>digest OR existing_mutation.actor_user_id IS DISTINCT FROM actor_user OR existing_mutation.actor_credential_id IS DISTINCT FROM actor_credential THEN RAISE EXCEPTION 'retry token was used for a different local mutation' USING ERRCODE='23505'; END IF;
    RETURN jsonb_populate_record(NULL::api.sheet_instances,existing_mutation.result);
  END IF;
  IF instance.lifecycle<>'active' OR instance.revision<>p_expected_revision THEN RAISE EXCEPTION 'Sheet Instance revision conflict or archive' USING ERRCODE='SB073'; END IF;
  IF jsonb_typeof(p_field_changes)<>'array' OR jsonb_array_length(p_field_changes)>32 OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>200 OR jsonb_typeof(p_cells)<>'array' OR jsonb_array_length(p_cells)>1000 OR jsonb_array_length(p_field_changes)+jsonb_array_length(p_cells)=0 THEN RAISE EXCEPTION 'local mutation requires a non-empty bounded batch' USING ERRCODE='22023'; END IF;
  state:=instance.state; fields:=state->'localFields';
  identity_kind:=instance.state->'resolvedRowIdentity'->>'kind';
  FOR change IN SELECT item FROM jsonb_array_elements(p_field_changes) item LOOP
    IF jsonb_typeof(change)<>'object' OR change->>'operation' NOT IN ('add','edit','retire') OR change-(CASE WHEN change->>'operation'='retire' THEN ARRAY['operation','fieldId'] ELSE ARRAY['operation','field'] END)<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid local field change' USING ERRCODE='22023'; END IF;
    new_field:=change->'field'; field_id:=coalesce(new_field->>'fieldId',change->>'fieldId'); PERFORM internal.sheet_definition_uuid(field_id,'local field change');
    IF field_id=ANY(seen_fields) THEN RAISE EXCEPTION 'duplicate local field change' USING ERRCODE='22023'; END IF; seen_fields:=array_append(seen_fields,field_id);
    SELECT item INTO old_field FROM jsonb_array_elements(fields) item WHERE item->>'fieldId'=field_id;
    IF change->>'operation'='add' THEN
      PERFORM internal.validate_sheet_field_definition(new_field,'local field add');
      IF new_field->'defaultValue'<>'null'::jsonb AND internal.sheet_local_cell_error(instance.workspace_id,new_field,new_field->'defaultValue') IS NOT NULL THEN RAISE EXCEPTION 'invalid local field default' USING ERRCODE='SB073'; END IF;
      IF old_field IS NOT NULL OR new_field->>'lifecycle'<>'active' OR new_field->'computation'->>'mode'<>'stored' THEN RAISE EXCEPTION 'local field add requires a new active stored field' USING ERRCODE='SB073'; END IF;
      fields:=fields||jsonb_build_array(new_field);
    ELSIF old_field IS NULL OR old_field->>'lifecycle'<>'active' THEN RAISE EXCEPTION 'unknown or retired local field' USING ERRCODE='SB073';
    ELSIF change->>'operation'='retire' THEN
      fields:=(SELECT jsonb_agg(CASE WHEN item->>'fieldId'=field_id THEN jsonb_set(item,'{lifecycle}','"retired"') ELSE item END ORDER BY ordinality) FROM jsonb_array_elements(fields) WITH ORDINALITY AS entries(item,ordinality));
    ELSE
      PERFORM internal.validate_sheet_field_definition(new_field,'local field edit');
      IF new_field->'defaultValue'<>'null'::jsonb AND internal.sheet_local_cell_error(instance.workspace_id,new_field,new_field->'defaultValue') IS NOT NULL THEN RAISE EXCEPTION 'invalid local field default' USING ERRCODE='SB073'; END IF;
      IF new_field->>'fieldId'<>field_id OR new_field->>'lifecycle'<>'active' OR new_field->'computation'->>'mode'<>'stored' THEN RAISE EXCEPTION 'local field edit must preserve active stored identity' USING ERRCODE='SB073'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_each(state->'localValues') r WHERE r.value ? field_id) AND
         (old_field->'key' IS DISTINCT FROM new_field->'key' OR (old_field->'logicalType' IS DISTINCT FROM new_field->'logicalType' AND old_field->>'logicalType'<>'text') OR old_field->'cardinality' IS DISTINCT FROM new_field->'cardinality' OR (old_field->'quantity' IS DISTINCT FROM new_field->'quantity' AND coalesce(old_field->'quantity','null'::jsonb)<>'null'::jsonb) OR old_field->'category' IS DISTINCT FROM new_field->'category' OR old_field->'relationship' IS DISTINCT FROM new_field->'relationship' OR old_field->'computation' IS DISTINCT FROM new_field->'computation') THEN RAISE EXCEPTION 'populated local field semantic identity is immutable' USING ERRCODE='SB073'; END IF;
      FOR value IN SELECT r.value->field_id FROM jsonb_each(state->'localValues') r WHERE r.value ? field_id LOOP IF internal.sheet_local_cell_error(instance.workspace_id,new_field,value) IS NOT NULL THEN RAISE EXCEPTION 'field edit is incompatible with existing local values' USING ERRCODE='SB073'; END IF; END LOOP;
      fields:=(SELECT jsonb_agg(CASE WHEN item->>'fieldId'=field_id THEN new_field ELSE item END ORDER BY ordinality) FROM jsonb_array_elements(fields) WITH ORDINALITY AS entries(item,ordinality));
    END IF;
  END LOOP;
  state:=jsonb_set(state,'{localFields}',fields);
  FOR row_item IN SELECT item FROM jsonb_array_elements(p_rows) item LOOP
    IF jsonb_typeof(row_item)<>'object' OR row_item->>'kind' NOT IN ('composed','local') THEN RAISE EXCEPTION 'invalid local row address' USING ERRCODE='22023'; END IF;
    row_key:=row_item->>'rowKey'; IF row_key=ANY(seen_rows) THEN RAISE EXCEPTION 'duplicate local row address' USING ERRCODE='22023'; END IF; seen_rows:=array_append(seen_rows,row_key);
    IF row_item->>'kind'='local' THEN
      IF row_item-ARRAY['kind','rowKey']<>'{}'::jsonb
         OR (identity_kind IS NOT NULL AND identity_kind<>'local')
         OR row_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      THEN RAISE EXCEPTION 'unknown local UUID row identity' USING ERRCODE='SB073'; END IF;
    ELSE
      IF row_item-ARRAY['kind','rowKey','identityValues','compositionOffset']<>'{}'::jsonb OR instance.state->'resolvedRowIdentity'->>'kind' NOT IN ('source','composite') OR jsonb_typeof(row_item->'identityValues')<>'array' OR jsonb_array_length(row_item->'identityValues')<>jsonb_array_length(instance.state->'resolvedRowIdentity'->'columnIds') OR jsonb_typeof(row_item->'compositionOffset')<>'number' OR (row_item->>'compositionOffset')::numeric<>trunc((row_item->>'compositionOffset')::numeric) OR (row_item->>'compositionOffset')::integer NOT BETWEEN 0 AND 10000 OR row_key<>internal.sheet_row_identity_key(instance.state->'resolvedRowIdentity',row_item->'identityValues') THEN RAISE EXCEPTION 'composed row identity mismatch' USING ERRCODE='SB073'; END IF;
      composition:=api.query_sheet_instance_rows_core036(instance.id,200,(row_item->>'compositionOffset')::integer);
      SELECT item INTO result_row FROM jsonb_array_elements(composition->'rows') item WHERE item->'identityValues'=row_item->'identityValues' LIMIT 1;
      IF (composition->>'revision')::bigint<>instance.revision OR result_row IS NULL THEN RAISE EXCEPTION 'composed row is absent from current controlled composition page' USING ERRCODE='SB073'; END IF;
    END IF;
  END LOOP;
  FOR cell IN SELECT item FROM jsonb_array_elements(p_cells) item LOOP
    IF jsonb_typeof(cell)<>'object' OR cell-ARRAY['rowKey','fieldId','value']<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid local cell mutation' USING ERRCODE='22023'; END IF;
    row_key:=cell->>'rowKey'; field_id:=cell->>'fieldId';
    IF NOT row_key=ANY(seen_rows) THEN RAISE EXCEPTION 'cell references an unverified row' USING ERRCODE='SB073'; END IF;
    IF row_key||':'||field_id=ANY(seen_cells) THEN RAISE EXCEPTION 'duplicate local cell address' USING ERRCODE='22023'; END IF; seen_cells:=array_append(seen_cells,row_key||':'||field_id);
    SELECT item INTO new_field FROM jsonb_array_elements(fields) item WHERE item->>'fieldId'=field_id AND item->>'lifecycle'='active';
    IF new_field IS NULL AND instance.source_definition_version_id IS NOT NULL THEN
      -- A declared column of the pinned Definition holds typed-in cells too.
      SELECT c.value->'field' INTO new_field
        FROM api.sheet_definition_versions v
        CROSS JOIN LATERAL jsonb_array_elements(v.configuration->'columns') c(value)
       WHERE v.id=instance.source_definition_version_id
         AND (c.value->>'id'=field_id OR c.value->'field'->>'fieldId'=field_id)
         AND c.value->'source'->>'kind'='declared'
         AND c.value->'field'->>'lifecycle'='active'
         AND c.value->'field'->'computation'->>'mode'='stored';
    END IF;
    IF new_field IS NULL THEN RAISE EXCEPTION 'unknown or retired local field' USING ERRCODE='SB073'; END IF;
    quantity:=internal.lab_quantities_in_unit(cell->'value',internal.lab_storage_unit(new_field->>'logicalType',new_field->'quantity'));
    IF quantity->>'error'='wrong_unit' THEN RAISE EXCEPTION 'invalid local cell: wrong_unit' USING ERRCODE='22023'; END IF;
    value:=quantity->'value';
    IF quantity ? 'entered' THEN PERFORM internal.log_quantity_entries(instance.workspace_id,'instance',instance.id,row_key,field_id,quantity->'entered',value,internal.lab_storage_unit(new_field->>'logicalType',new_field->'quantity')); END IF;
    error_code:=internal.sheet_local_cell_error(instance.workspace_id,new_field,value); IF error_code IS NOT NULL THEN RAISE EXCEPTION 'invalid local cell: %',error_code USING ERRCODE='22023'; END IF;
    effective:=CASE WHEN value='null'::jsonb AND NOT (new_field->>'nullable')::boolean THEN new_field->'defaultValue' ELSE value END;
    IF NOT state->'localValues' ? row_key THEN state:=jsonb_set(state,ARRAY['localValues',row_key],'{}'::jsonb,true); END IF;
    state:=jsonb_set(state,ARRAY['localValues',row_key,field_id],effective,true);
  END LOOP;
  IF state=instance.state THEN RAISE EXCEPTION 'local mutation must change Instance state' USING ERRCODE='22023'; END IF;
  PERFORM internal.validate_sheet_instance_state(state); PERFORM set_config('sheetbase.sheet_instance_write','rpc-v1',true);
  UPDATE api.sheet_instances SET state=state,revision=revision+1,updated_at=now(),updated_by_user_id=actor_user,updated_by_credential_id=actor_credential WHERE id=instance.id RETURNING * INTO instance;
  affected:=jsonb_build_object(
    'rowKeys',(SELECT coalesce(jsonb_agg(row_key ORDER BY row_key),'[]'::jsonb) FROM (SELECT DISTINCT item->>'rowKey' row_key FROM jsonb_array_elements(p_cells) item) affected_rows),
    'fieldIds',(SELECT coalesce(jsonb_agg(field_id ORDER BY field_id),'[]'::jsonb) FROM (SELECT DISTINCT unnest(seen_fields||ARRAY(SELECT item->>'fieldId' FROM jsonb_array_elements(p_cells) item)) field_id) affected_fields),
    'cells',to_jsonb(seen_cells)
  );
  INSERT INTO api.sheet_instance_local_mutations(workspace_id,instance_id,retry_token,request_digest,result_revision,result,actor_user_id,actor_credential_id,operation,affected) VALUES(instance.workspace_id,instance.id,p_retry_token,digest,instance.revision,to_jsonb(instance),actor_user,actor_credential,'local_mutation',affected);
  RETURN instance;
END $function$;

