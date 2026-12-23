-- A check of the lab's setup for good data.
--
-- 1. `data_check_report` reads every in-use record field and lists what a lab
--    can do better: a unit written only in a field's name ("IC50 (nM)"), and a
--    field that never says what it means. Each finding carries the one-click
--    fix and what it would change. Nothing is stored for a finding; it is
--    worked out from the fields each time.
-- 2. `apply_data_check_fix` makes a fix and writes down what it changed, so
--    `undo_data_check_fix` can put it back. A fix only fills in what is empty:
--    it never replaces a unit or a description someone wrote.
-- 3. `dismiss_data_check` / `restore_data_check` keep a finding quiet, for good,
--    until someone brings it back.

CREATE TABLE api.data_check_fixes (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    check_key text NOT NULL,
    subject_id uuid NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    model_version integer,
    applied_by_user_id text,
    applied_by_credential_id uuid,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    undone_at timestamp with time zone,
    undone_by_user_id text,
    CONSTRAINT chk_data_check_fixes_key CHECK (check_key IN ('unit_in_name', 'no_description')),
    CONSTRAINT chk_data_check_fixes_shape CHECK (jsonb_typeof(before) = 'object' AND jsonb_typeof(after) = 'object')
);
--> statement-breakpoint
ALTER TABLE api.data_check_fixes OWNER TO migrator;
--> statement-breakpoint
CREATE INDEX idx_data_check_fixes_workspace ON api.data_check_fixes (workspace_id, applied_at DESC);
--> statement-breakpoint
COMMENT ON TABLE api.data_check_fixes IS 'Fixes made from the data check, with the values before and after, so each can be undone.';
--> statement-breakpoint
ALTER TABLE api.data_check_fixes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY data_check_fixes_select ON api.data_check_fixes FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY data_check_fixes_select_api_client ON api.data_check_fixes FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.data_check_fixes TO authenticated, api_client;
--> statement-breakpoint

CREATE TABLE api.data_check_dismissals (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    check_key text NOT NULL,
    subject_id uuid NOT NULL,
    dismissed_by_user_id text,
    dismissed_by_credential_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_data_check_dismissals_key CHECK (check_key IN ('unit_in_name', 'no_description')),
    CONSTRAINT uq_data_check_dismissals UNIQUE (workspace_id, check_key, subject_id)
);
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.data_check_dismissals IS 'Findings of the data check that someone chose to leave as they are. They stay quiet until restored.';
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY data_check_dismissals_select ON api.data_check_dismissals FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY data_check_dismissals_select_api_client ON api.data_check_dismissals FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.data_check_dismissals TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('data_check.fixed'), ('data_check.fix_undone'), ('data_check.dismissed'), ('data_check.restored')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('data_check.fixed'), ('data_check.fix_undone'), ('data_check.dismissed'), ('data_check.restored')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

DO $$
DECLARE
  v_def text;
  v_name text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  FOREACH v_name IN ARRAY ARRAY['data_check_fix', 'data_check_dismissal'] LOOP
    IF position(('''' || v_name || '''::text') IN v_def) = 0 THEN
      v_def := replace(v_def, '::text]', '::text, ''' || v_name || '''::text]');
    END IF;
  END LOOP;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- The unit a field's name already carries: the last bracket group, one word
-- long, with a letter, %, ° or µ in it. "IC50 (nM)" gives nM. The report says
-- whether the app knows the unit, so a person can look at an odd one first.
CREATE FUNCTION internal.data_check_unit_in_label(p_label text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN m[1] ~ '[[:alpha:]%°µ]' THEN m[1] END
    FROM (SELECT regexp_match(coalesce(p_label, ''), '[(\[]\s*([^()\[\]\s]{1,20})\s*[)\]]\s*$') AS m) x
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_unit_in_label(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_unit_in_label(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.data_check_unit_in_label(text) TO authenticated, api_client;
--> statement-breakpoint

-- The name without that trailing bracket group.
CREATE FUNCTION internal.data_check_label_without_unit(p_label text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN internal.data_check_unit_in_label(p_label) IS NULL THEN btrim(p_label)
              ELSE btrim(regexp_replace(p_label, '\s*[(\[][^()\[\]]*[)\]]\s*$', '')) END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_label_without_unit(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_label_without_unit(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.data_check_label_without_unit(text) TO authenticated, api_client;
--> statement-breakpoint

-- A starting sentence for a description: "IC50 of a compound, in nM."
CREATE FUNCTION internal.data_check_description_for(p_label text, p_model_name text, p_unit text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT upper(left(base, 1)) || substr(base, 2) || ' of a ' || lower(p_model_name)
         || CASE WHEN p_unit IS NULL THEN '' ELSE ', in ' || p_unit END || '.'
    FROM (SELECT CASE WHEN p_unit IS NULL THEN btrim(p_label)
                      ELSE internal.data_check_label_without_unit(p_label) END AS base) x
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_description_for(text, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_description_for(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.data_check_description_for(text, text, text) TO authenticated, api_client;
--> statement-breakpoint

-- The fields a lab's record types have right now. A record type the lab made
-- (a "workspace model") is read from its latest published version, which is
-- what records show; a built-in kind, such as a sample, from its field rows.
-- For a workspace model, `draft_version` is set when a newer draft exists, and
-- `latest_unit` / `latest_description` are what the newest version says, so a
-- change waiting in a draft is not offered twice.
CREATE TYPE internal.data_check_field AS (
    id uuid, kind text, model_name text, field_name text, label text, description text,
    display_order integer, logical_type text, unit jsonb, quantity jsonb, versioned boolean,
    draft_version integer, latest_unit jsonb, latest_description text
);
--> statement-breakpoint
ALTER TYPE internal.data_check_field OWNER TO migrator;
--> statement-breakpoint
CREATE FUNCTION internal.data_check_fields(p_workspace_id uuid)
RETURNS SETOF internal.data_check_field
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH latest AS (
    SELECT DISTINCT ON (v.model_id) v.model_id, v.definition, m.key, m.name
      FROM api.record_model_versions v
      JOIN api.record_models m ON m.id = v.model_id
     WHERE v.workspace_id = p_workspace_id AND v.lifecycle = 'published'
     ORDER BY v.model_id, v.version DESC
  ), newer AS (
    SELECT DISTINCT ON (v.model_id) v.model_id, v.definition, v.version
      FROM api.record_model_versions v
      JOIN latest l ON l.model_id = v.model_id
     WHERE v.workspace_id = p_workspace_id AND v.lifecycle = 'draft'
       AND v.version > (SELECT max(p.version) FROM api.record_model_versions p
                         WHERE p.model_id = v.model_id AND p.lifecycle = 'published')
     ORDER BY v.model_id, v.version DESC
  )
  SELECT (f ->> 'id')::uuid, l.key, l.name, f ->> 'field_name', f ->> 'label',
         nullif(f ->> 'description', ''), coalesce((f ->> 'display_order')::integer, 0),
         f ->> 'logical_type', nullif(f -> 'unit', 'null'::jsonb), nullif(f -> 'quantity', 'null'::jsonb), true,
         n.version,
         CASE WHEN n.model_id IS NULL THEN nullif(f -> 'unit', 'null'::jsonb)
              ELSE nullif(df -> 'unit', 'null'::jsonb) END,
         CASE WHEN n.model_id IS NULL THEN nullif(f ->> 'description', '')
              ELSE nullif(df ->> 'description', '') END
    FROM latest l
    CROSS JOIN LATERAL jsonb_array_elements(l.definition -> 'fields') f
    LEFT JOIN newer n ON n.model_id = l.model_id
    LEFT JOIN LATERAL (
      SELECT d AS df FROM jsonb_array_elements(n.definition -> 'fields') d
       WHERE d ->> 'id' = f ->> 'id' LIMIT 1
    ) dd ON true
   WHERE coalesce(f ->> 'lifecycle', 'active') = 'active'
  UNION ALL
  SELECT d.id, d.kind, coalesce(k.label, d.kind), d.field_name, d.label, nullif(d.description, ''),
         d.display_order, d.logical_type, d.unit, d.quantity, false,
         NULL::integer, d.unit, nullif(d.description, '')
    FROM api.record_field_definitions d
    LEFT JOIN api.model_kinds k ON k.key = d.kind
   WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active'
     AND NOT EXISTS (SELECT 1 FROM latest l WHERE l.key = d.kind)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_fields(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_fields(uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.data_check_report() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_findings jsonb;
  v_summary jsonb;
BEGIN
  IF v_ws IS NULL OR NOT api.is_workspace_member(v_ws) THEN
    RAISE EXCEPTION 'workspace member required' USING ERRCODE = '42501';
  END IF;

  WITH fields AS (
    SELECT f.*, internal.data_check_unit_in_label(f.label) AS label_unit
      FROM internal.data_check_fields(v_ws) f
  ),
  raw AS (
    SELECT 'unit_in_name'::text AS check_key, f.id, f.kind, f.model_name, f.field_name, f.label, f.display_order,
           'The unit ' || f.label_unit || ' is only in the name.' AS message,
           f.label_unit AS suggestion,
           (SELECT r.dimension NOT LIKE 'unit:%' FROM internal.lab_unit_resolve(f.label_unit) r) AS known_unit,
           CASE WHEN f.latest_unit IS NOT NULL THEN f.draft_version END AS draft_version,
           f.versioned AS goes_to_draft
      FROM fields f
     WHERE f.logical_type IN ('integer', 'decimal')
       AND f.label_unit IS NOT NULL
       AND f.unit IS NULL AND f.quantity IS NULL
    UNION ALL
    SELECT 'no_description', f.id, f.kind, f.model_name, f.field_name, f.label, f.display_order,
           'It does not say what it means.',
           internal.data_check_description_for(f.label, f.model_name,
             CASE WHEN f.logical_type IN ('integer', 'decimal') THEN coalesce(f.label_unit, f.unit ->> 'symbol', f.quantity ->> 'storageUnit') END),
           NULL::boolean,
           CASE WHEN f.latest_description IS NOT NULL THEN f.draft_version END,
           f.versioned
      FROM fields f
     WHERE f.description IS NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'key', r.check_key || ':' || r.id,
           'check', r.check_key,
           'subject_kind', 'model_field',
           'subject_id', r.id,
           'model_key', r.kind,
           'model_name', r.model_name,
           'field_name', r.field_name,
           'field_label', r.label,
           'message', r.message,
           'suggestion', r.suggestion,
           'known_unit', r.known_unit,
           'draft_version', r.draft_version,
           'goes_to_draft', r.goes_to_draft,
           'dismissed', EXISTS (SELECT 1 FROM api.data_check_dismissals d
                                 WHERE d.workspace_id = v_ws AND d.check_key = r.check_key AND d.subject_id = r.id)
         ) ORDER BY r.model_name, r.display_order, r.check_key), '[]'::jsonb)
    INTO v_findings
    FROM raw r;

  SELECT jsonb_build_object(
           'fields_checked', count(*),
           'numbers', count(*) FILTER (WHERE logical_type IN ('integer', 'decimal')),
           'numbers_with_unit', count(*) FILTER (WHERE logical_type IN ('integer', 'decimal') AND (unit IS NOT NULL OR quantity IS NOT NULL)),
           'described', count(*) FILTER (WHERE description IS NOT NULL)
         )
    INTO v_summary
    FROM internal.data_check_fields(v_ws);

  RETURN jsonb_build_object(
    'findings', v_findings,
    'open', (SELECT count(*) FROM jsonb_array_elements(v_findings) x
              WHERE NOT (x->>'dismissed')::boolean AND x->>'draft_version' IS NULL),
    'in_draft', (SELECT count(*) FROM jsonb_array_elements(v_findings) x
                  WHERE NOT (x->>'dismissed')::boolean AND x->>'draft_version' IS NOT NULL),
    'dismissed', (SELECT count(*) FROM jsonb_array_elements(v_findings) x WHERE (x->>'dismissed')::boolean),
    'summary', v_summary
  );
END $$;
--> statement-breakpoint
ALTER FUNCTION api.data_check_report() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.data_check_report() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.data_check_report() TO authenticated, api_client;
--> statement-breakpoint

-- Puts a change on one field. A built-in kind's field row changes at once. A
-- record type the lab made changes only in a draft version (a published
-- version never changes, and publishing is a review step that is not skipped):
-- the draft that is open, or a new one made from the latest published version.
-- p_patch holds `unit` and/or `description`; a JSON null clears one. Returns the
-- draft's version number, or NULL when the field row itself changed.
CREATE FUNCTION internal.data_check_write_field(p_field api.record_field_definitions, p_patch jsonb, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_model api.record_models;
  v_latest api.record_model_versions;
  v_draft api.record_model_versions;
  v_fields jsonb;
BEGIN
  SELECT * INTO v_model FROM api.record_models WHERE workspace_id = p_field.workspace_id AND key = p_field.kind;
  IF v_model.id IS NOT NULL AND EXISTS (SELECT 1 FROM api.record_model_versions WHERE model_id = v_model.id) THEN
    SELECT * INTO v_latest FROM api.record_model_versions WHERE model_id = v_model.id ORDER BY version DESC LIMIT 1;
    IF v_latest.lifecycle = 'draft' THEN
      v_draft := v_latest;
    ELSE
      v_draft := api.create_record_model_version(v_model.id, p_reason);
    END IF;
    SELECT coalesce(jsonb_agg(CASE WHEN (f ->> 'id')::uuid = p_field.id THEN f || p_patch ELSE f END ORDER BY ord), '[]'::jsonb)
      INTO v_fields
      FROM jsonb_array_elements(v_draft.definition -> 'fields') WITH ORDINALITY t(f, ord);
    v_draft := api.replace_record_model_version_definition(
      v_draft.id, v_draft.revision, v_draft.definition || jsonb_build_object('fields', v_fields),
      CASE WHEN v_latest.lifecycle = 'draft' THEN coalesce(nullif(v_draft.reason, ''), p_reason) ELSE p_reason END);
    RETURN v_draft.version;
  END IF;
  UPDATE api.record_field_definitions
     SET unit = CASE WHEN p_patch ? 'unit' THEN nullif(p_patch -> 'unit', 'null'::jsonb) ELSE unit END,
         description = CASE WHEN p_patch ? 'description' THEN p_patch ->> 'description' ELSE description END,
         updated_at = now()
   WHERE id = p_field.id;
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_write_field(api.record_field_definitions, jsonb, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_write_field(api.record_field_definitions, jsonb, text) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.apply_data_check_fix(p_check text, p_subject_id uuid, p_value text DEFAULT NULL) RETURNS api.data_check_fixes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_field api.record_field_definitions;
  v_now internal.data_check_field;
  v_claims jsonb := api.claim_probe();
  v_new text;
  v_patch jsonb;
  v_before jsonb;
  v_after jsonb;
  v_version integer;
  v_row api.data_check_fixes;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_field FROM api.record_field_definitions
   WHERE id = p_subject_id AND workspace_id = v_ws FOR UPDATE;
  IF v_field.id IS NULL THEN
    RAISE EXCEPTION 'field not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_field.lifecycle <> 'active' THEN
    RAISE EXCEPTION 'only a field in use can be fixed here' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_now FROM internal.data_check_fields(v_ws) f WHERE f.id = v_field.id;
  IF v_now.id IS NULL THEN
    RAISE EXCEPTION 'only a field in use can be fixed here' USING ERRCODE = '22023';
  END IF;

  IF p_check = 'unit_in_name' THEN
    IF v_now.logical_type NOT IN ('integer', 'decimal') THEN
      RAISE EXCEPTION 'only a number field has a unit' USING ERRCODE = '22023';
    END IF;
    IF v_now.unit IS NOT NULL OR v_now.quantity IS NOT NULL OR v_now.latest_unit IS NOT NULL THEN
      RAISE EXCEPTION 'this field already has a unit, or one is waiting in a draft' USING ERRCODE = '22023';
    END IF;
    v_new := coalesce(nullif(btrim(p_value), ''), internal.data_check_unit_in_label(v_now.label));
    IF v_new IS NULL THEN
      RAISE EXCEPTION 'the name has no unit in it; say which unit to set' USING ERRCODE = '22023';
    END IF;
    IF length(v_new) > 40 THEN
      RAISE EXCEPTION 'a unit is up to 40 characters' USING ERRCODE = '22023';
    END IF;
    v_before := jsonb_build_object('unit', NULL);
    v_after := jsonb_build_object('unit', jsonb_build_object('symbol', v_new));
  ELSIF p_check = 'no_description' THEN
    IF v_now.description IS NOT NULL OR v_now.latest_description IS NOT NULL THEN
      RAISE EXCEPTION 'this field already has a description, or one is waiting in a draft' USING ERRCODE = '22023';
    END IF;
    v_new := nullif(btrim(p_value), '');
    IF v_new IS NULL THEN
      RAISE EXCEPTION 'write what the field means' USING ERRCODE = '22023';
    END IF;
    IF length(v_new) > 400 THEN
      RAISE EXCEPTION 'a description is up to 400 characters' USING ERRCODE = '22023';
    END IF;
    v_before := jsonb_build_object('description', NULL);
    v_after := jsonb_build_object('description', v_new);
  ELSE
    RAISE EXCEPTION 'unknown check: %', p_check USING ERRCODE = '22023';
  END IF;

  v_version := internal.data_check_write_field(
    v_field, v_after,
    'Data check: ' || CASE p_check WHEN 'unit_in_name' THEN 'set the unit of ' ELSE 'describe ' END || v_now.label);

  INSERT INTO api.data_check_fixes (workspace_id, check_key, subject_id, before, after, model_version, applied_by_user_id, applied_by_credential_id)
  VALUES (v_ws, p_check, v_field.id, v_before, v_after, v_version, v_claims->>'sub', nullif(v_claims->>'credential_id', '')::uuid)
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'data_check_fix', v_row.id, 'create', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('model_key', v_now.kind, 'model_name', v_now.model_name, 'field_label', v_now.label));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.apply_data_check_fix(text, uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.apply_data_check_fix(text, uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.apply_data_check_fix(text, uuid, text) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.undo_data_check_fix(p_fix_id uuid) RETURNS api.data_check_fixes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.data_check_fixes;
  v_field api.record_field_definitions;
  v_now internal.data_check_field;
  v_claims jsonb := api.claim_probe();
  v_version integer;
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
  SELECT * INTO v_now FROM internal.data_check_fields(v_ws) f WHERE f.id = v_row.subject_id;
  IF v_field.id IS NULL OR v_now.id IS NULL THEN
    RAISE EXCEPTION 'the field is gone, so there is nothing to undo' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.check_key = 'unit_in_name' THEN
    IF v_now.latest_unit IS DISTINCT FROM v_row.after -> 'unit' THEN
      RAISE EXCEPTION 'the unit was changed since, so it was left as it is' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF v_now.latest_description IS DISTINCT FROM v_row.after ->> 'description' THEN
      RAISE EXCEPTION 'the description was changed since, so it was left as it is' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_version := internal.data_check_write_field(v_field, v_row.before, 'Data check: undo the fix to ' || v_now.label);
  UPDATE api.data_check_fixes SET undone_at = now(), undone_by_user_id = v_claims->>'sub'
   WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'data_check_fix', v_row.id, 'update', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('model_key', v_now.kind, 'field_label', v_now.label));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.undo_data_check_fix(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.undo_data_check_fix(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.undo_data_check_fix(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.dismiss_data_check(p_check text, p_subject_id uuid) RETURNS api.data_check_dismissals
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_claims jsonb := api.claim_probe();
  v_row api.data_check_dismissals;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_check NOT IN ('unit_in_name', 'no_description') THEN
    RAISE EXCEPTION 'unknown check: %', p_check USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.record_field_definitions WHERE id = p_subject_id AND workspace_id = v_ws) THEN
    RAISE EXCEPTION 'field not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_row FROM api.data_check_dismissals
   WHERE workspace_id = v_ws AND check_key = p_check AND subject_id = p_subject_id;
  IF v_row.id IS NOT NULL THEN
    RETURN v_row;
  END IF;
  INSERT INTO api.data_check_dismissals (workspace_id, check_key, subject_id, dismissed_by_user_id, dismissed_by_credential_id)
  VALUES (v_ws, p_check, p_subject_id, v_claims->>'sub', nullif(v_claims->>'credential_id', '')::uuid)
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'data_check_dismissal', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.dismiss_data_check(text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.dismiss_data_check(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.dismiss_data_check(text, uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.restore_data_check(p_check text, p_subject_id uuid) RETURNS api.data_check_dismissals
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.data_check_dismissals;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  DELETE FROM api.data_check_dismissals
   WHERE workspace_id = v_ws AND check_key = p_check AND subject_id = p_subject_id
  RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'this finding was not dismissed' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'data_check_dismissal', v_row.id, 'delete', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.restore_data_check(text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.restore_data_check(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.restore_data_check(text, uuid) TO authenticated;

--> statement-breakpoint

-- A starter record type can now say each field's unit and what it means, so a
-- new lab starts with "IC50" in nM instead of "IC50 (nM)" with no unit.
CREATE OR REPLACE FUNCTION api.create_registry_model(p_key text, p_name text, p_prefix text, p_description text, p_fields jsonb, p_key_fields text[], p_sequence_field text DEFAULT NULL::text)
 RETURNS api.record_models
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_model api.record_models;
  v_field jsonb;
  v_order integer := 0;
  v_fields jsonb := '[]'::jsonb;
  v_def api.record_field_definitions;
BEGIN
  PERFORM api.require_capability(v_workspace_id, 'schema.edit');
  PERFORM api.require_capability(v_workspace_id, 'schema.publish');
  v_model := api.create_workspace_model(v_workspace_id, p_key, p_name, p_prefix, p_description);
  FOR v_field IN SELECT * FROM jsonb_array_elements(p_fields) LOOP
    v_order := v_order + 1;
    INSERT INTO api.record_field_definitions
      (workspace_id, kind, field_name, label, display_order, logical_type, nullable,
       validation, lifecycle, created_by_user_id, section, show_in_list, ask_on_create,
       unit, description)
    VALUES (v_workspace_id, p_key, v_field ->> 'field_name', v_field ->> 'label', v_order,
            coalesce(v_field ->> 'logical_type', 'text'), true, '{}'::jsonb, 'active',
            api.current_user_id(), nullif(v_field ->> 'section', ''),
            coalesce((v_field ->> 'show_in_list')::boolean, false), true,
            CASE WHEN nullif(btrim(v_field ->> 'unit'), '') IS NOT NULL
                 THEN jsonb_build_object('symbol', btrim(v_field ->> 'unit')) END,
            nullif(btrim(v_field ->> 'description'), ''))
    RETURNING * INTO v_def;
    v_fields := v_fields || (to_jsonb(v_def) || '{"options":[]}'::jsonb);
  END LOOP;
  INSERT INTO api.record_model_versions
    (workspace_id, model_id, version, revision, lifecycle, definition, published_at,
     created_by_user_id, updated_by_user_id)
  VALUES (v_workspace_id, v_model.id, 1, 1, 'published', jsonb_build_object('fields', v_fields), now(),
          api.current_user_id(), api.current_user_id());
  UPDATE api.record_models SET lifecycle = 'published' WHERE id = v_model.id;
  SELECT * INTO v_model FROM api.set_model_registry(p_key, true, p_key_fields, p_sequence_field);
  RETURN v_model;
END $function$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.create_starter_model(p_key text, p_name text, p_prefix text, p_description text, p_fields jsonb, p_incident_log boolean DEFAULT false)
 RETURNS api.record_models
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_model api.record_models;
  v_field jsonb;
  v_option jsonb;
  v_order integer := 0;
  v_option_order integer;
  v_type text;
  v_fields jsonb := '[]'::jsonb;
  v_options jsonb;
  v_def api.record_field_definitions;
  v_opt api.model_field_options;
BEGIN
  PERFORM api.require_capability(v_workspace_id, 'schema.edit');
  PERFORM api.require_capability(v_workspace_id, 'schema.publish');
  v_model := api.create_workspace_model(v_workspace_id, p_key, p_name, p_prefix, p_description);
  FOR v_field IN SELECT * FROM jsonb_array_elements(p_fields) LOOP
    v_order := v_order + 1;
    v_type := coalesce(v_field ->> 'logical_type', 'text');
    INSERT INTO api.record_field_definitions
      (workspace_id, kind, field_name, label, display_order, logical_type, nullable,
       validation, lifecycle, created_by_user_id, section, show_in_list, ask_on_create,
       category_source, unit, description)
    VALUES (v_workspace_id, p_key, v_field ->> 'field_name', v_field ->> 'label', v_order,
            v_type, true, '{}'::jsonb, 'active',
            api.current_user_id(), nullif(v_field ->> 'section', ''),
            coalesce((v_field ->> 'show_in_list')::boolean, false), true,
            CASE WHEN v_type = 'category' THEN '{"kind":"embedded"}'::jsonb END,
            CASE WHEN nullif(btrim(v_field ->> 'unit'), '') IS NOT NULL
                 THEN jsonb_build_object('symbol', btrim(v_field ->> 'unit')) END,
            nullif(btrim(v_field ->> 'description'), ''))
    RETURNING * INTO v_def;
    v_options := '[]'::jsonb;
    IF v_type = 'category' THEN
      v_option_order := 0;
      FOR v_option IN SELECT * FROM jsonb_array_elements(coalesce(v_field -> 'options', '[]'::jsonb)) LOOP
        v_option_order := v_option_order + 1;
        INSERT INTO api.model_field_options (definition_id, key, label, display_order)
        VALUES (v_def.id, v_option ->> 'key', v_option ->> 'label', v_option_order)
        RETURNING * INTO v_opt;
        v_options := v_options || to_jsonb(v_opt);
      END LOOP;
    END IF;
    v_fields := v_fields || (to_jsonb(v_def) || jsonb_build_object('options', v_options));
  END LOOP;
  INSERT INTO api.record_model_versions
    (workspace_id, model_id, version, revision, lifecycle, definition, published_at,
     created_by_user_id, updated_by_user_id)
  VALUES (v_workspace_id, v_model.id, 1, 1, 'published', jsonb_build_object('fields', v_fields), now(),
          api.current_user_id(), api.current_user_id());
  UPDATE api.record_models SET lifecycle = 'published' WHERE id = v_model.id
  RETURNING * INTO v_model;
  IF coalesce(p_incident_log, false) THEN
    PERFORM api.set_model_incident_log(p_key, true);
  END IF;
  RETURN v_model;
END $function$;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('data_check_report', '{"operation":"data_check_report","rpc":"data_check_report","label":"Check the lab’s setup for good data","description":"Looks at every record field in use and lists what could be better for the data: a unit that sits only in a number field’s name (`IC50 (nM)`), and a field that never says what it means. Each finding names its field and record type, says what is wrong in a line, and carries a `suggestion` (the unit, or a starting description) that the matching fix would write. A finding whose fix already waits in a draft version of its record type has `draft_version` set; one someone dismissed has `dismissed: true`. `open` counts the findings still to look at, `in_draft` those waiting for a draft to be published, `dismissed` the dismissed ones, and `summary` the fields checked, how many numbers have a unit and how many fields have a description. Changes nothing.","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_data_check_fix', '{"operation":"apply_data_check_fix","rpc":"apply_data_check_fix","label":"Fix a finding of the data check","description":"Fixes one finding. `unit_in_name` sets the field’s unit (`p_value` or, if left out, the unit written in its name); `no_description` sets its description to `p_value`. It only fills in what is empty: a unit or description someone wrote is never replaced, and no stored value changes. A built-in kind such as a sample changes at once. A record type the lab made changes only in a draft version (`model_version` says which), because publishing a version is a review step that is never skipped; publish it from the record type’s page. Returns the fix with the `before` and `after`; give its `id` to `undo_data_check_fix` to put it back. Needs to edit the schema. Sends `data_check.fixed`.","arguments":[{"name":"p_check","type":"text","required":true,"nullable":false},{"name":"p_subject_id","type":"uuid","required":true,"nullable":false},{"name":"p_value","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('undo_data_check_fix', '{"operation":"undo_data_check_fix","rpc":"undo_data_check_fix","label":"Undo a fix of the data check","description":"Puts a field back as it was before a fix, in the same draft if it is still open, or in a new draft if the fix was published since. Refused if the fix was already undone, or if the unit or description was changed since, so later work is not lost. Needs to edit the schema. Returns the fix. Sends `data_check.fix_undone`.","arguments":[{"name":"p_fix_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('dismiss_data_check', '{"operation":"dismiss_data_check","rpc":"dismiss_data_check","label":"Dismiss a finding of the data check","description":"Keeps a finding quiet because the lab means it that way. It stays dismissed until `restore_data_check`. Asking again for one already dismissed changes nothing. Needs to edit the schema. Returns the dismissal. Sends `data_check.dismissed`.","arguments":[{"name":"p_check","type":"text","required":true,"nullable":false},{"name":"p_subject_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('restore_data_check', '{"operation":"restore_data_check","rpc":"restore_data_check","label":"Bring a dismissed finding back","description":"Brings a dismissed finding back into the report. Refused if it was not dismissed. Needs to edit the schema. Returns the dismissal. Sends `data_check.restored`.","arguments":[{"name":"p_check","type":"text","required":true,"nullable":false},{"name":"p_subject_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
