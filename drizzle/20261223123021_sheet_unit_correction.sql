-- A unit set by mistake can be corrected on a column that has values. The
-- numbers are kept as they are and only their label changes: nothing is
-- converted. The type of a column that already has one still cannot change.
-- The change is in the sheet's change log like any other edit to its state.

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
         (old_field->'key' IS DISTINCT FROM new_field->'key' OR (old_field->'logicalType' IS DISTINCT FROM new_field->'logicalType' AND old_field->>'logicalType'<>'text') OR old_field->'cardinality' IS DISTINCT FROM new_field->'cardinality' OR old_field->'category' IS DISTINCT FROM new_field->'category' OR old_field->'relationship' IS DISTINCT FROM new_field->'relationship' OR old_field->'computation' IS DISTINCT FROM new_field->'computation') THEN RAISE EXCEPTION 'populated local field semantic identity is immutable' USING ERRCODE='SB073'; END IF;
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


-- A calculated column answers in the unit its formula carries, so when a column
-- it reads is relabelled the answer has to be relabelled too. Its type still
-- cannot change.
CREATE OR REPLACE FUNCTION api.mutate_sheet_instance_calculations(p_instance_id uuid, p_expected_revision bigint, p_retry_token uuid, p_changes jsonb) RETURNS api.sheet_instances
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_variable
DECLARE instance api.sheet_instances; prior api.sheet_instance_calculation_mutations; actor text:=api.current_user_id(); digest text;
  change jsonb; calculation jsonb; old_calculation jsonb; calculations jsonb; calculation_id text; seen text[]:='{}';
BEGIN
 IF p_instance_id IS NOT NULL THEN PERFORM internal.assert_object_access('instance',p_instance_id,'edit'); END IF;
  SELECT * INTO instance FROM api.sheet_instances WHERE id=p_instance_id FOR UPDATE;
  IF instance.id IS NULL OR actor IS NULL OR NOT api.is_workspace_writer(instance.workspace_id) THEN RAISE EXCEPTION 'workspace member required' USING ERRCODE='42501'; END IF;
  digest:=encode(sha256(convert_to(jsonb_build_object('instanceId',p_instance_id,'expectedRevision',p_expected_revision,'changes',p_changes)::text,'UTF8')),'hex');
  SELECT * INTO prior FROM api.sheet_instance_calculation_mutations WHERE instance_id=p_instance_id AND retry_token=p_retry_token;
  IF prior.id IS NOT NULL THEN IF prior.request_digest<>digest OR prior.actor_user_id<>actor THEN RAISE EXCEPTION 'retry token was used for a different calculation mutation' USING ERRCODE='23505'; END IF; RETURN jsonb_populate_record(NULL::api.sheet_instances,prior.result); END IF;
  IF instance.lifecycle<>'active' OR instance.revision<>p_expected_revision THEN RAISE EXCEPTION 'Sheet Instance revision conflict or archive' USING ERRCODE='SB073'; END IF;
  IF p_retry_token IS NULL OR jsonb_typeof(p_changes)<>'array' OR jsonb_array_length(p_changes) NOT BETWEEN 1 AND 32 THEN RAISE EXCEPTION 'calculation mutation requires a retry token and bounded non-empty changes' USING ERRCODE='22023'; END IF;
  calculations:=coalesce(instance.state->'instanceCalculations','[]'::jsonb);
  FOR change IN SELECT value FROM jsonb_array_elements(p_changes) LOOP
    IF change->>'operation' NOT IN ('add','edit','retire') OR change-(CASE WHEN change->>'operation'='retire' THEN ARRAY['operation','calculationId'] ELSE ARRAY['operation','calculation'] END)<>'{}'::jsonb THEN RAISE EXCEPTION 'invalid calculation change' USING ERRCODE='22023'; END IF;
    calculation:=change->'calculation'; calculation_id:=coalesce(calculation->>'id',change->>'calculationId'); PERFORM internal.sheet_definition_uuid(calculation_id,'calculation change');
    IF calculation_id=ANY(seen) THEN RAISE EXCEPTION 'duplicate calculation change' USING ERRCODE='22023'; END IF; seen:=array_append(seen,calculation_id);
    SELECT value INTO old_calculation FROM jsonb_array_elements(calculations) WHERE value->>'id'=calculation_id;
    IF change->>'operation'='add' THEN
      PERFORM internal.validate_sheet_instance_calculation(calculation,'calculation add');
      IF old_calculation IS NOT NULL OR calculation->>'lifecycle'<>'active' THEN RAISE EXCEPTION 'calculation add requires a new active identity' USING ERRCODE='SB083'; END IF;
      calculations:=calculations||jsonb_build_array(calculation);
    ELSIF old_calculation IS NULL OR old_calculation->>'lifecycle'<>'active' THEN RAISE EXCEPTION 'unknown or retired calculation' USING ERRCODE='SB083';
    ELSIF change->>'operation'='retire' THEN
      calculations:=(SELECT jsonb_agg(CASE WHEN value->>'id'=calculation_id THEN jsonb_set(value,'{lifecycle}','"retired"') ELSE value END ORDER BY ordinality) FROM jsonb_array_elements(calculations) WITH ORDINALITY);
    ELSE
      PERFORM internal.validate_sheet_instance_calculation(calculation,'calculation edit');
      IF calculation->>'id'<>calculation_id OR calculation->>'lifecycle'<>'active' OR calculation->'outputField'->>'logicalType' IS DISTINCT FROM old_calculation->'outputField'->>'logicalType' THEN RAISE EXCEPTION 'calculation edit must preserve output semantic identity' USING ERRCODE='SB083'; END IF;
      calculations:=(SELECT jsonb_agg(CASE WHEN value->>'id'=calculation_id THEN calculation ELSE value END ORDER BY ordinality) FROM jsonb_array_elements(calculations) WITH ORDINALITY);
    END IF;
  END LOOP;
  instance.state:=jsonb_set(instance.state,'{instanceCalculations}',calculations,true); PERFORM internal.validate_sheet_instance_state(instance.state); PERFORM internal.validate_sheet_instance_calculation_dependencies(instance.source_definition_version_id,instance.state);
  PERFORM set_config('sheetbase.sheet_instance_write','rpc-v1',true);
  UPDATE api.sheet_instances SET state=instance.state,revision=revision+1,updated_at=now(),updated_by_user_id=actor WHERE id=instance.id RETURNING * INTO instance;
  INSERT INTO api.sheet_instance_calculation_mutations(workspace_id,instance_id,retry_token,request_digest,operation,result_revision,result,actor_user_id) VALUES(instance.workspace_id,instance.id,p_retry_token,digest,'definition_mutation',instance.revision,to_jsonb(instance),actor);
  RETURN instance;
END $$;
