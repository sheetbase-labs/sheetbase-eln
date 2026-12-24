-- Formula fields on records.
--
-- A record model field can carry a formula (validation.formula, such as
-- =[mass_g]/[volume_ml]). Its value is worked out by the app from the other
-- fields of the same record and stored with them in custom_fields, so it
-- sorts, filters, exports and reads through the API, the lake and the setup
-- file like any other field. Nobody types it: a write that changes it is
-- refused unless it comes from the app's trusted calculation.
--
-- A signed (locked) record, and a record waiting for review, keep the value
-- they had: the trusted write skips them, and a record cannot be locked while
-- its calculated values are behind its inputs.

CREATE OR REPLACE FUNCTION internal.guard_record_model_definition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE f jsonb; model api.record_models; seen_ids uuid[]:='{}'; seen_keys text[]:='{}'; field_id uuid; taken text;
BEGIN
  SELECT * INTO model FROM api.record_models WHERE id=NEW.model_id;
  IF model.workspace_id IS DISTINCT FROM NEW.workspace_id OR jsonb_typeof(NEW.definition->'fields') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid Record Model definition' USING ERRCODE='22023';
  END IF;
  IF NEW.definition ? 'migrationScope' AND NEW.definition->>'migrationScope' NOT IN ('new-records-only','also-migrate-open-experiments') THEN
    RAISE EXCEPTION 'invalid migration scope' USING ERRCODE='22023';
  END IF;
  FOR f IN SELECT value FROM jsonb_array_elements(NEW.definition->'fields') LOOP
    PERFORM internal.canonical_model_field_value(jsonb_populate_record(NULL::api.record_field_definitions,
      f || jsonb_build_object('cardinality',coalesce(f->>'cardinality','one'))));
    field_id := (f->>'id')::uuid;
    IF (field_id IS NOT NULL AND f->>'field_name' ~ '^[a-z][a-z0-9_]{0,59}$'
      AND length(btrim(f->>'label')) BETWEEN 1 AND 200
      AND f->>'logical_type' IN ('text','integer','decimal','boolean','date','timestamp','category','reference','time','duration','well','person')
      AND jsonb_typeof(f->'nullable')='boolean' AND f->>'lifecycle' IN ('active','retired')
      AND coalesce(f->>'cardinality','one')='one' AND jsonb_typeof(f->'validation')='object') IS NOT TRUE THEN
      RAISE EXCEPTION 'invalid Record Model field' USING ERRCODE='SB071';
    END IF;
    IF field_id=ANY(seen_ids) OR f->>'field_name'=ANY(seen_keys) THEN
      RAISE EXCEPTION 'duplicate Record Model field' USING ERRCODE='SB071';
    END IF;
    seen_ids:=seen_ids||field_id; seen_keys:=seen_keys||(f->>'field_name');
    IF EXISTS(SELECT 1 FROM api.record_field_definitions d WHERE d.id=field_id
      AND (d.workspace_id<>NEW.workspace_id OR d.kind<>model.key)) OR EXISTS(
      SELECT 1 FROM api.record_model_versions v CROSS JOIN LATERAL jsonb_array_elements(v.definition->'fields') old_field
      WHERE v.model_id=NEW.model_id AND v.lifecycle='published' AND old_field->>'id'=f->>'id'
        AND old_field->>'field_name' IS DISTINCT FROM f->>'field_name') THEN
      RAISE EXCEPTION 'published field identity cannot change or be borrowed' USING ERRCODE='SB070';
    END IF;
    -- A calculated field is written by the app, never by a person. It is a number
    -- or text, may be empty, and reads only fields that are not calculated.
    IF f->'validation' ? 'formula' THEN
      IF f->>'logical_type' NOT IN ('integer','decimal','text')
         OR f->'nullable' IS DISTINCT FROM 'true'::jsonb
         OR (f->'validation') - 'formula' <> '{}'::jsonb
         OR jsonb_typeof(f->'validation'->'formula') IS DISTINCT FROM 'string'
         OR f->'validation'->>'formula' !~ '^=.+'
         OR length(f->'validation'->>'formula') > 500
         OR coalesce(f->>'required_for','') <> ''
         OR (f->'default_value' IS NOT NULL AND f->'default_value' <> 'null'::jsonb) THEN
        RAISE EXCEPTION 'A calculated field must be a number or text that can be empty, with a formula that starts with = and a limit of 500 characters.' USING ERRCODE='SB071';
      END IF;
      IF EXISTS (
        SELECT 1 FROM regexp_matches(f->'validation'->>'formula', '\[([a-z][a-z0-9_]*)\]', 'g') ref
        JOIN jsonb_array_elements(NEW.definition->'fields') other ON other->>'field_name' = ref[1]
        WHERE other->'validation' ? 'formula') THEN
        RAISE EXCEPTION 'A calculated field cannot read another calculated field.' USING ERRCODE='SB071';
      END IF;
    END IF;
    IF f->'quantity' IS NOT NULL AND f->'quantity'<>'null'::jsonb AND
      (f->>'logical_type' NOT IN ('integer','decimal') OR coalesce(f->'quantity'->>'kind','')='' OR
       coalesce(f->'quantity'->>'dimension','')='' OR coalesce(f->'quantity'->>'storageUnit','')='') THEN
      RAISE EXCEPTION 'quantity requires kind, dimension and storageUnit on a numeric field' USING ERRCODE='SB071';
    END IF;
  END LOOP;
  SELECT k INTO taken FROM internal.model_family_field_keys(NEW.workspace_id, model.key) k
   WHERE k = ANY(seen_keys) LIMIT 1;
  IF taken IS NOT NULL THEN
    RAISE EXCEPTION 'field % is already used by a related model', taken USING ERRCODE='SB082';
  END IF;
  RETURN NEW;
END $function$;
--> statement-breakpoint

-- What a record's calculated values were worked out from, and what each came to.
CREATE TABLE api.record_formula_results (
    record_id uuid NOT NULL REFERENCES api.records(id) ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    inputs_hash text NOT NULL,
    results jsonb NOT NULL DEFAULT '{}'::jsonb,
    computed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT record_formula_results_pkey PRIMARY KEY (record_id),
    CONSTRAINT chk_record_formula_results_results CHECK (jsonb_typeof(results) = 'object')
);
--> statement-breakpoint
ALTER TABLE api.record_formula_results OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.record_formula_results IS 'For each record with calculated fields: a fingerprint of the inputs the values were worked out from, and per field whether it is a value, empty or an error with the reason.';
--> statement-breakpoint
CREATE INDEX idx_record_formula_results_workspace ON api.record_formula_results (workspace_id);
--> statement-breakpoint
ALTER TABLE api.record_formula_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY record_formula_results_select ON api.record_formula_results FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY record_formula_results_select_api_client ON api.record_formula_results FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.record_formula_results TO authenticated, api_client;
--> statement-breakpoint

-- The active calculated fields of a record's model (and its parents).
CREATE FUNCTION internal.record_formula_fields(p_workspace uuid, p_kind text, p_version uuid) RETURNS SETOF api.record_field_definitions
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT d.* FROM internal.record_model_fields(p_workspace, p_kind, p_version) d
   WHERE d.lifecycle = 'active' AND d.validation ? 'formula'
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_formula_fields(uuid, text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.record_formula_fields(uuid, text, uuid) FROM PUBLIC;
--> statement-breakpoint

-- A fingerprint of everything a record's calculated values are worked out from:
-- its other fields and the model version they are read under.
CREATE FUNCTION internal.record_formula_inputs_hash(p_record api.records) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT md5(coalesce((
      SELECT jsonb_object_agg(e.key, e.value)
        FROM jsonb_each(p_record.custom_fields) e
       WHERE e.key NOT IN (SELECT f.field_name FROM internal.record_formula_fields(p_record.workspace_id, p_record.kind, p_record.model_version_id) f)
    ), '{}'::jsonb)::text || coalesce(p_record.model_version_id::text, ''))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_formula_inputs_hash(api.records) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.record_formula_inputs_hash(api.records) FROM PUBLIC;
--> statement-breakpoint

-- A calculated value is written only by the trusted calculation below.
CREATE FUNCTION internal.refuse_formula_value_edit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  f record;
  changed boolean;
BEGIN
  IF coalesce(current_setting('sheetbase.formula_write', true), '') = 'on' THEN RETURN NEW; END IF;
  -- Migrations and the loader of a lab's data have not dropped to a lower role.
  IF current_setting('role', true) IN ('none', '') THEN RETURN NEW; END IF;
  FOR f IN SELECT d.field_name, d.label FROM internal.record_formula_fields(NEW.workspace_id, NEW.kind, NEW.model_version_id) d LOOP
    IF TG_OP = 'INSERT' THEN
      changed := coalesce(NEW.custom_fields -> f.field_name, 'null'::jsonb) <> 'null'::jsonb;
    ELSE
      changed := (NEW.custom_fields -> f.field_name) IS DISTINCT FROM (OLD.custom_fields -> f.field_name);
    END IF;
    IF changed THEN
      RAISE EXCEPTION '% is calculated from a formula, so it cannot be edited. Change the fields it reads instead.', f.label USING ERRCODE = 'SB071';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.refuse_formula_value_edit() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER c_formula_values BEFORE INSERT OR UPDATE OF custom_fields ON api.records
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_formula_value_edit();
--> statement-breakpoint

-- A record is locked (signed) only once its calculated values match its fields.
CREATE FUNCTION internal.refuse_lock_with_stale_formulas() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM internal.record_formula_fields(NEW.workspace_id, NEW.kind, NEW.model_version_id))
     AND NOT EXISTS (SELECT 1 FROM api.record_formula_results x
                      WHERE x.record_id = NEW.id AND x.inputs_hash = internal.record_formula_inputs_hash(NEW)) THEN
    RAISE EXCEPTION 'The calculated fields of this record are still being worked out. Open the record, wait a moment and try again.' USING ERRCODE = 'SB097';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.refuse_lock_with_stale_formulas() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER records_lock_needs_current_formulas BEFORE UPDATE OF locked_at ON api.records
  FOR EACH ROW WHEN (OLD.locked_at IS NULL AND NEW.locked_at IS NOT NULL)
  EXECUTE FUNCTION internal.refuse_lock_with_stale_formulas();
--> statement-breakpoint

-- What the app needs to work a record's calculated values out. Read only; the
-- caller must be able to see the record.
CREATE FUNCTION internal.record_formula_snapshot(p_actor text, p_record_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  r api.records;
BEGIN
  SELECT * INTO r FROM api.records WHERE id = p_record_id;
  IF r.id IS NULL OR NOT EXISTS (
       SELECT 1 FROM api.workspace_memberships m
        WHERE m.workspace_id = r.workspace_id AND m.user_id = p_actor AND m.suspended_at IS NULL
          AND m.role <> 'client_viewer'
          AND (r.project_id IS NULL OR (SELECT can_view FROM internal.project_permissions_for(r.project_id, p_actor)))) THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'recordId', r.id,
    'locked', r.locked_at IS NOT NULL OR r.archived_at IS NOT NULL OR r.deleted_at IS NOT NULL,
    'held', internal.record_in_open_review(r.id),
    'inputsHash', internal.record_formula_inputs_hash(r),
    'customFields', r.custom_fields,
    'fields', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.field_name, 'label', d.label, 'logicalType', d.logical_type,
          'nullable', d.nullable, 'quantity', d.quantity, 'unit', d.unit, 'validation', d.validation,
          'cardinality', d.cardinality)
        ORDER BY d.display_order, d.field_name)
        FROM internal.record_model_fields(r.workspace_id, r.kind, r.model_version_id) d
       WHERE d.lifecycle = 'active'), '[]'::jsonb));
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.record_formula_snapshot(text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.record_formula_snapshot(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.record_formula_snapshot(text, uuid) TO formula_writer;
--> statement-breakpoint

-- Records whose calculated values are behind their
-- fields: not locked, archived or waiting for review. The actor is the person
-- who last changed the record.
CREATE FUNCTION internal.records_needing_formulas(p_limit integer DEFAULT 200) RETURNS TABLE (record_id uuid, workspace_id uuid, actor_user_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT r.id, r.workspace_id, coalesce(r.updated_by_user_id, r.created_by_user_id)
    FROM api.records r
   WHERE r.locked_at IS NULL AND r.archived_at IS NULL AND r.deleted_at IS NULL
     AND r.model_version_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM internal.record_formula_fields(r.workspace_id, r.kind, r.model_version_id))
     AND NOT EXISTS (SELECT 1 FROM api.record_formula_results x
                      WHERE x.record_id = r.id AND x.inputs_hash = internal.record_formula_inputs_hash(r))
     AND NOT internal.record_in_open_review(r.id)
   ORDER BY r.updated_at DESC
   LIMIT least(greatest(p_limit, 1), 1000)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.records_needing_formulas(integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.records_needing_formulas(integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.records_needing_formulas(integer) TO formula_writer;
--> statement-breakpoint

-- The trusted write. The app works the values out; this checks the person may
-- edit the record, that the record is free to change and that the values were
-- worked out from its current fields, then stores them.
CREATE FUNCTION internal.apply_trusted_record_formulas(p_actor text, p_record_id uuid, p_inputs_hash text, p_values jsonb, p_results jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  r api.records;
  names text[];
  k text;
BEGIN
  IF jsonb_typeof(p_values) <> 'object' OR jsonb_typeof(p_results) <> 'object' OR p_inputs_hash IS NULL THEN
    RAISE EXCEPTION 'invalid calculated values' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM api.records WHERE id = p_record_id FOR UPDATE;
  IF r.id IS NULL OR NOT EXISTS (
       SELECT 1 FROM api.workspace_memberships m
        WHERE m.workspace_id = r.workspace_id AND m.user_id = p_actor AND m.suspended_at IS NULL
          AND m.role IN ('owner','admin','member','steward','scientist','analyst','reviewer')
          AND (r.project_id IS NULL OR (SELECT can_edit FROM internal.project_permissions_for(r.project_id, p_actor)))) THEN
    RAISE EXCEPTION 'record not found' USING ERRCODE = '42501';
  END IF;
  IF r.locked_at IS NOT NULL OR r.archived_at IS NOT NULL OR r.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'kept', 'reason', 'locked');
  END IF;
  IF internal.record_in_open_review(r.id) THEN
    RETURN jsonb_build_object('status', 'kept', 'reason', 'in_review');
  END IF;
  IF internal.record_formula_inputs_hash(r) IS DISTINCT FROM p_inputs_hash THEN
    RETURN jsonb_build_object('status', 'stale');
  END IF;
  SELECT coalesce(array_agg(d.field_name), '{}') INTO names FROM internal.record_formula_fields(r.workspace_id, r.kind, r.model_version_id) d;
  FOR k IN SELECT jsonb_object_keys(p_values) UNION SELECT jsonb_object_keys(p_results) LOOP
    IF NOT k = ANY(names) THEN RAISE EXCEPTION 'not a calculated field: %', k USING ERRCODE = '22023'; END IF;
  END LOOP;
  PERFORM set_config('sheetbase.formula_write', 'on', true);
  UPDATE api.records SET custom_fields = custom_fields || p_values
   WHERE id = r.id AND custom_fields IS DISTINCT FROM (custom_fields || p_values);
  PERFORM set_config('sheetbase.formula_write', '', true);
  INSERT INTO api.record_formula_results (record_id, workspace_id, inputs_hash, results, computed_at)
  VALUES (r.id, r.workspace_id, p_inputs_hash, p_results, now())
  ON CONFLICT (record_id) DO UPDATE SET inputs_hash = EXCLUDED.inputs_hash, results = EXCLUDED.results, computed_at = EXCLUDED.computed_at;
  RETURN jsonb_build_object('status', 'applied');
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.apply_trusted_record_formulas(text, uuid, text, jsonb, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.apply_trusted_record_formulas(text, uuid, text, jsonb, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.apply_trusted_record_formulas(text, uuid, text, jsonb, jsonb) TO formula_writer;

-- The pipeline action text for the record type definition now explains formulas.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('replace_record_model_version_definition', '{"operation":"replace_record_model_version_definition","rpc":"replace_record_model_version_definition","label":"Change a draft version of a record type","description":"Replaces what a draft version holds (its fields, sections and layout) with `p_definition`. A number or text field can be calculated: put `formula` in its `validation`, such as `{ \"formula\": \"=[cells]/[wells]\" }`, reading other fields by key in square brackets; the app works the value out, the field is read-only and a signed record keeps its value. Returns the version.","arguments":[{"name":"p_version_id","type":"uuid","required":true,"nullable":false},{"name":"p_expected_revision","type":"bigint","required":true,"nullable":false},{"name":"p_definition","type":"jsonb","required":true,"nullable":false},{"name":"p_reason","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
