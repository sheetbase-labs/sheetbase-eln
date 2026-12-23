-- The data check also looks for a text field that names a record type ("Sample",
-- "Supplier") and so should be a link, and it looks at dataset columns as well
-- as record fields.
--
-- A fix for a missing link adds a link field next to the text one. The text and
-- its values stay as they are; people can move to the link when they are ready.
-- Dataset columns, like the record types a lab made, change only in a draft
-- version, because publishing a version is a review step that is never skipped.

ALTER TABLE api.data_check_fixes DROP CONSTRAINT chk_data_check_fixes_key;
--> statement-breakpoint
ALTER TABLE api.data_check_fixes ADD CONSTRAINT chk_data_check_fixes_key
    CHECK (check_key IN ('unit_in_name', 'no_description', 'text_should_link'));
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals DROP CONSTRAINT chk_data_check_dismissals_key;
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals ADD CONSTRAINT chk_data_check_dismissals_key
    CHECK (check_key IN ('unit_in_name', 'no_description', 'text_should_link'));
--> statement-breakpoint

-- The record type a text field's name points at: a built-in kind or a record
-- type the lab made, other than the one the field is on. "Samples" and "Parent
-- sample" both give sample. NULL when the name points at nothing.
CREATE FUNCTION internal.data_check_link_target(p_workspace_id uuid, p_label text, p_own text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH l AS (SELECT lower(btrim(coalesce(p_label, ''))) AS n),
  targets AS (
    SELECT k.key, lower(k.label) AS name FROM api.model_kinds k
     WHERE k.key IN ('sample', 'material', 'experiment', 'project', 'study', 'instrument')
    UNION ALL
    SELECT m.key, lower(m.name) FROM api.record_models m WHERE m.workspace_id = p_workspace_id
  )
  SELECT t.key
    FROM targets t, l
   WHERE t.key IS DISTINCT FROM p_own
     AND (l.n = t.name OR l.n = t.name || 's' OR l.n LIKE '% ' || t.name OR l.n LIKE '% ' || t.name || 's')
   ORDER BY length(t.name) DESC, t.key
   LIMIT 1
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_link_target(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_link_target(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint

-- The columns of the lab's dataset schemas, read from the latest version that
-- is not a draft (what datasets show). `draft_version` and the `latest_*`
-- values come from a newer draft, so a change waiting there is not offered twice.
CREATE TYPE internal.data_check_dataset_field AS (
    field_id uuid, schema_id uuid, schema_key text, schema_name text, key text, label text,
    description text, display_order integer, logical_type text, quantity jsonb, relationship jsonb,
    draft_version integer, latest_quantity jsonb, latest_description text, link_in_draft boolean
);
--> statement-breakpoint
ALTER TYPE internal.data_check_dataset_field OWNER TO migrator;
--> statement-breakpoint
CREATE FUNCTION internal.data_check_dataset_fields(p_workspace_id uuid)
RETURNS SETOF internal.data_check_dataset_field
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  WITH latest AS (
    SELECT DISTINCT ON (v.schema_id) v.id, v.schema_id, v.version, d.key, d.name
      FROM api.dataset_schema_versions v
      JOIN api.dataset_schema_definitions d ON d.id = v.schema_id
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle <> 'retired' AND v.lifecycle <> 'draft'
     ORDER BY v.schema_id, v.version DESC
  ), newer AS (
    SELECT v.id, v.schema_id, v.version
      FROM api.dataset_schema_versions v
      JOIN latest l ON l.schema_id = v.schema_id
     WHERE v.lifecycle = 'draft' AND v.version > l.version
  )
  SELECT f.field_id, l.schema_id, l.key, l.name, f.key, f.label, nullif(f.description, ''), f.display_order,
         f.logical_type, f.quantity, f.relationship, n.version,
         CASE WHEN n.id IS NULL THEN f.quantity ELSE df.quantity END,
         CASE WHEN n.id IS NULL THEN nullif(f.description, '') ELSE nullif(df.description, '') END,
         coalesce((SELECT true FROM api.dataset_schema_version_fields x
                    WHERE x.schema_version_id = n.id AND x.key = f.key || '_link' LIMIT 1), false)
    FROM latest l
    JOIN api.dataset_schema_version_fields f ON f.schema_version_id = l.id AND f.lifecycle = 'active'
    LEFT JOIN newer n ON n.schema_id = l.schema_id
    LEFT JOIN api.dataset_schema_version_fields df ON df.schema_version_id = n.id AND df.field_id = f.field_id
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_dataset_fields(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_dataset_fields(uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.data_check_report() RETURNS jsonb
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
    SELECT f.*, internal.data_check_unit_in_label(f.label) AS label_unit,
           CASE WHEN f.logical_type = 'text' THEN internal.data_check_link_target(v_ws, f.label, f.kind) END AS link_target
      FROM internal.data_check_fields(v_ws) f
  ),
  dfields AS (
    SELECT f.*, internal.data_check_unit_in_label(f.label) AS label_unit,
           CASE WHEN f.logical_type = 'text' THEN internal.data_check_link_target(v_ws, f.label, NULL) END AS link_target
      FROM internal.data_check_dataset_fields(v_ws) f
  ),
  raw AS (
    SELECT 'unit_in_name'::text AS check_key, 'model_field'::text AS subject_kind, f.id, f.kind AS model_key, f.kind AS model_ref,
           f.model_name, f.field_name, f.label, f.display_order,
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
    SELECT 'no_description', 'model_field', f.id, f.kind, f.kind, f.model_name, f.field_name, f.label, f.display_order,
           'It does not say what it means.',
           internal.data_check_description_for(f.label, f.model_name,
             CASE WHEN f.logical_type IN ('integer', 'decimal') THEN coalesce(f.label_unit, f.unit ->> 'symbol', f.quantity ->> 'storageUnit') END),
           NULL::boolean,
           CASE WHEN f.latest_description IS NOT NULL THEN f.draft_version END,
           f.versioned
      FROM fields f
     WHERE f.description IS NULL
    UNION ALL
    SELECT 'text_should_link', 'model_field', f.id, f.kind, f.kind, f.model_name, f.field_name, f.label, f.display_order,
           'It names a ' || f.link_target || '. A link keeps the two connected.',
           f.link_target, NULL::boolean,
           (SELECT m.version FROM api.record_model_versions m
              JOIN api.record_models rm ON rm.id = m.model_id
             WHERE rm.workspace_id = v_ws AND rm.key = f.kind AND m.lifecycle = 'draft'
               AND m.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('field_name', f.field_name || '_link'))
             ORDER BY m.version DESC LIMIT 1),
           f.versioned
      FROM fields f
     WHERE f.link_target IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM internal.data_check_fields(v_ws) g
                        WHERE g.kind = f.kind AND g.logical_type = 'reference' AND g.field_name = f.field_name || '_link')
       AND NOT EXISTS (SELECT 1 FROM internal.data_check_fields(v_ws) g
                        WHERE g.kind = f.kind AND g.logical_type = 'reference'
                        AND (lower(g.label) IN (replace(f.link_target, '_', ' '), replace(f.link_target, '_', ' ') || 's')
                             OR lower(g.label) LIKE lower(f.label) || '%'))
    UNION ALL
    SELECT 'unit_in_name', 'dataset_column', f.field_id, f.schema_key, f.schema_id::text, f.schema_name, f.key, f.label, f.display_order,
           'The unit ' || f.label_unit || ' is only in the name.', f.label_unit,
           (SELECT r.dimension NOT LIKE 'unit:%' FROM internal.lab_unit_resolve(f.label_unit) r),
           CASE WHEN f.latest_quantity IS NOT NULL THEN f.draft_version END, true
      FROM dfields f
     WHERE f.logical_type IN ('integer', 'decimal') AND f.label_unit IS NOT NULL AND f.quantity IS NULL
    UNION ALL
    SELECT 'no_description', 'dataset_column', f.field_id, f.schema_key, f.schema_id::text, f.schema_name, f.key, f.label, f.display_order,
           'It does not say what it means.',
           internal.data_check_description_for(f.label, f.schema_name,
             CASE WHEN f.logical_type IN ('integer', 'decimal') THEN coalesce(f.label_unit, f.quantity ->> 'storageUnit') END),
           NULL::boolean,
           CASE WHEN f.latest_description IS NOT NULL THEN f.draft_version END, true
      FROM dfields f
     WHERE f.description IS NULL
    UNION ALL
    SELECT 'text_should_link', 'dataset_column', f.field_id, f.schema_key, f.schema_id::text, f.schema_name, f.key, f.label, f.display_order,
           'It names a ' || f.link_target || '. A link keeps the two connected.',
           f.link_target, NULL::boolean,
           CASE WHEN f.link_in_draft THEN f.draft_version END, true
      FROM dfields f
     WHERE f.link_target IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM internal.data_check_dataset_fields(v_ws) g
                        WHERE g.schema_id = f.schema_id AND g.logical_type = 'reference'
                          AND (g.key = f.key || '_link' OR g.relationship -> 'target' ->> 'modelKey' = f.link_target))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'key', r.check_key || ':' || r.id,
           'check', r.check_key,
           'subject_kind', r.subject_kind,
           'subject_id', r.id,
           'model_key', r.model_key,
           'model_ref', r.model_ref,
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
         ) ORDER BY r.subject_kind DESC, r.model_name, r.display_order,
                    CASE r.check_key WHEN 'unit_in_name' THEN 0 WHEN 'text_should_link' THEN 1 ELSE 2 END), '[]'::jsonb)
    INTO v_findings
    FROM raw r;

  SELECT jsonb_build_object(
           'fields_checked', count(*),
           'numbers', count(*) FILTER (WHERE logical_type IN ('integer', 'decimal')),
           'numbers_with_unit', count(*) FILTER (WHERE logical_type IN ('integer', 'decimal') AND has_unit),
           'described', count(*) FILTER (WHERE description IS NOT NULL)
         )
    INTO v_summary
    FROM (
      SELECT logical_type, description, (unit IS NOT NULL OR quantity IS NOT NULL) AS has_unit
        FROM internal.data_check_fields(v_ws)
      UNION ALL
      SELECT logical_type, description, quantity IS NOT NULL
        FROM internal.data_check_dataset_fields(v_ws)
    ) s;

  RETURN jsonb_build_object(
    'findings', v_findings,
    'open', (SELECT count(*) FROM jsonb_array_elements(v_findings) x
              WHERE NOT (x->>'dismissed')::boolean AND x->>'draft_version' IS NULL),
    'in_draft', (SELECT count(*) FROM jsonb_array_elements(v_findings) x
                  WHERE NOT (x->>'dismissed')::boolean AND x->>'draft_version' IS NOT NULL),
    'dismissed', (SELECT count(*) FROM jsonb_array_elements(v_findings) x WHERE (x->>'dismissed')::boolean),
    'summary', v_summary,
    'recent_fixes', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'check', x.check_key, 'subject_id', x.subject_id,
               'model_key', x.model_key, 'model_name', x.model_name, 'field_label', x.label,
               'before', x.before, 'after', x.after, 'model_version', x.model_version, 'applied_at', x.applied_at
             ) ORDER BY x.applied_at DESC), '[]'::jsonb)
        FROM (
          SELECT fx.*, coalesce(f.kind, d.schema_key) AS model_key, coalesce(f.model_name, d.schema_name) AS model_name,
                 coalesce(f.label, d.label) AS label
            FROM api.data_check_fixes fx
            LEFT JOIN internal.data_check_fields(v_ws) f ON f.id = fx.subject_id
            LEFT JOIN internal.data_check_dataset_fields(v_ws) d ON d.field_id = fx.subject_id
           WHERE fx.workspace_id = v_ws AND fx.undone_at IS NULL AND coalesce(f.id, d.field_id) IS NOT NULL
           ORDER BY fx.applied_at DESC LIMIT 50
        ) x)
  );
END $$;
--> statement-breakpoint

-- The draft of a record type the lab made: the one that is open, or a new one
-- made from the latest published version. NULL for a built-in kind.
CREATE FUNCTION internal.data_check_model_draft(p_workspace_id uuid, p_kind text, p_reason text) RETURNS api.record_model_versions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_model api.record_models;
  v_latest api.record_model_versions;
BEGIN
  SELECT * INTO v_model FROM api.record_models WHERE workspace_id = p_workspace_id AND key = p_kind;
  IF v_model.id IS NULL OR NOT EXISTS (SELECT 1 FROM api.record_model_versions WHERE model_id = v_model.id) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_latest FROM api.record_model_versions WHERE model_id = v_model.id ORDER BY version DESC LIMIT 1;
  IF v_latest.lifecycle = 'draft' THEN
    RETURN v_latest;
  END IF;
  RETURN api.create_record_model_version(v_model.id, p_reason);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_model_draft(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_model_draft(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint

-- The draft of a dataset schema: the open one, or a new one forked from the latest version.
CREATE FUNCTION internal.data_check_dataset_draft(p_schema_id uuid) RETURNS api.dataset_schema_versions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_latest api.dataset_schema_versions;
BEGIN
  SELECT * INTO v_latest FROM api.dataset_schema_versions WHERE schema_id = p_schema_id ORDER BY version DESC LIMIT 1;
  IF v_latest.id IS NULL THEN
    RAISE EXCEPTION 'the dataset schema has no version' USING ERRCODE = 'P0002';
  END IF;
  IF v_latest.lifecycle = 'draft' THEN
    RETURN v_latest;
  END IF;
  RETURN internal.fork_dataset_schema_version(v_latest.id);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_dataset_draft(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_dataset_draft(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Adds a link field next to a text field of a record type, to p_target.
-- A built-in kind gets a field row; a record type the lab made gets the field in
-- its draft. Returns {version, field_id, field_name, label}.
CREATE FUNCTION internal.data_check_add_link_field(p_field api.record_field_definitions, p_target text, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_draft api.record_model_versions;
  v_name text := left(p_field.field_name, 56) || '_link';
  v_label text := left(p_field.label, 190) || ' link';
  v_rel jsonb := jsonb_build_object('target', jsonb_build_object('kind', 'model', 'modelKey', p_target), 'cardinality', 'one');
  v_id uuid := gen_random_uuid();
  v_order integer;
  v_fields jsonb;
BEGIN
  v_draft := internal.data_check_model_draft(p_field.workspace_id, p_field.kind, p_reason);
  IF v_draft.id IS NOT NULL THEN
    IF v_draft.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('field_name', v_name)) THEN
      RAISE EXCEPTION 'a field called % is already there', v_name USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(max((f ->> 'display_order')::integer), 0) + 1 INTO v_order
      FROM jsonb_array_elements(v_draft.definition -> 'fields') f;
    v_fields := (v_draft.definition -> 'fields') || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'field_name', v_name, 'label', v_label, 'logical_type', 'reference', 'nullable', true,
      'validation', '{}'::jsonb, 'lifecycle', 'active', 'cardinality', 'one', 'display_order', v_order,
      'relationship', v_rel, 'unit', NULL, 'default_value', NULL, 'options', '[]'::jsonb,
      'section', p_field.section, 'description', 'The ' || replace(p_target, '_', ' ') || ' this points at.'));
    v_draft := api.replace_record_model_version_definition(
      v_draft.id, v_draft.revision, v_draft.definition || jsonb_build_object('fields', v_fields),
      coalesce(nullif(v_draft.reason, ''), p_reason));
    RETURN jsonb_build_object('version', v_draft.version, 'field_id', v_id, 'field_name', v_name, 'label', v_label);
  END IF;
  IF EXISTS (SELECT 1 FROM api.record_field_definitions WHERE workspace_id = p_field.workspace_id AND kind = p_field.kind AND field_name = v_name) THEN
    RAISE EXCEPTION 'a field called % is already there', v_name USING ERRCODE = '22023';
  END IF;
  INSERT INTO api.record_field_definitions
    (id, workspace_id, kind, field_name, label, display_order, logical_type, nullable, validation, lifecycle,
     created_by_user_id, section, relationship, cardinality, show_in_list, ask_on_create, description)
  VALUES (v_id, p_field.workspace_id, p_field.kind, v_name, v_label,
          (SELECT coalesce(max(display_order), 0) + 1 FROM api.record_field_definitions WHERE workspace_id = p_field.workspace_id AND kind = p_field.kind),
          'reference', true, '{}'::jsonb, 'active', api.current_user_id(), p_field.section, v_rel, 'one', false, false,
          'The ' || replace(p_target, '_', ' ') || ' this points at.');
  RETURN jsonb_build_object('version', NULL, 'field_id', v_id, 'field_name', v_name, 'label', v_label);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_add_link_field(api.record_field_definitions, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_add_link_field(api.record_field_definitions, text, text) FROM PUBLIC;
--> statement-breakpoint

-- Takes a link field made by the data check out again. A field that is only in a
-- draft is removed from it; one that was published, or is a built-in kind's, is
-- retired, so nothing anyone entered is lost. Returns the draft version or NULL.
CREATE FUNCTION internal.data_check_remove_link_field(p_workspace_id uuid, p_kind text, p_link_id uuid, p_reason text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_draft api.record_model_versions;
  v_published boolean;
  v_fields jsonb;
BEGIN
  v_draft := internal.data_check_model_draft(p_workspace_id, p_kind, p_reason);
  IF v_draft.id IS NOT NULL THEN
    SELECT EXISTS (SELECT 1 FROM api.record_model_versions v JOIN api.record_models m ON m.id = v.model_id
                    WHERE m.workspace_id = p_workspace_id AND m.key = p_kind AND v.lifecycle = 'published'
                      AND v.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('id', p_link_id)))
      INTO v_published;
    SELECT coalesce(jsonb_agg(CASE WHEN v_published AND (f ->> 'id')::uuid = p_link_id
                                   THEN f || jsonb_build_object('lifecycle', 'retired') ELSE f END ORDER BY ord), '[]'::jsonb)
      INTO v_fields
      FROM jsonb_array_elements(v_draft.definition -> 'fields') WITH ORDINALITY t(f, ord)
     WHERE v_published OR (f ->> 'id')::uuid IS DISTINCT FROM p_link_id;
    v_draft := api.replace_record_model_version_definition(
      v_draft.id, v_draft.revision, v_draft.definition || jsonb_build_object('fields', v_fields),
      coalesce(nullif(v_draft.reason, ''), p_reason));
    RETURN v_draft.version;
  END IF;
  UPDATE api.record_field_definitions SET lifecycle = 'retired', updated_at = now()
   WHERE id = p_link_id AND workspace_id = p_workspace_id;
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_remove_link_field(uuid, text, uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_remove_link_field(uuid, text, uuid, text) FROM PUBLIC;
--> statement-breakpoint

-- One change to a dataset column, in a draft of its schema. p_patch holds
-- `quantity` and/or `description` (a JSON null clears one), or `add_link` with
-- {field_id, key, label, relationship} to add a link column, or `remove_link`
-- with {field_id, retire} to take one out again. Returns the draft's version.
CREATE FUNCTION internal.data_check_write_dataset_column(p_schema_id uuid, p_field_id uuid, p_patch jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_draft api.dataset_schema_versions;
  v_base api.dataset_schema_version_fields;
  v_link jsonb;
BEGIN
  v_draft := internal.data_check_dataset_draft(p_schema_id);
  IF p_patch ? 'add_link' THEN
    v_link := p_patch -> 'add_link';
    SELECT * INTO v_base FROM api.dataset_schema_version_fields
     WHERE schema_version_id = v_draft.id AND field_id = p_field_id;
    INSERT INTO api.dataset_schema_version_fields
      (schema_version_id, field_id, key, label, logical_type, nullable, validation, relationship, cardinality, lifecycle, display_order, description)
    VALUES (v_draft.id, (v_link ->> 'field_id')::uuid, v_link ->> 'key', v_link ->> 'label', 'reference', true, '{}'::jsonb,
            v_link -> 'relationship', 'one', 'active',
            (SELECT coalesce(max(display_order), 0) + 1 FROM api.dataset_schema_version_fields WHERE schema_version_id = v_draft.id),
            'The ' || replace(v_link -> 'relationship' -> 'target' ->> 'modelKey', '_', ' ') || ' this points at.');
  ELSIF p_patch ? 'remove_link' THEN
    v_link := p_patch -> 'remove_link';
    IF (v_link ->> 'retire')::boolean THEN
      UPDATE api.dataset_schema_version_fields SET lifecycle = 'retired'
       WHERE schema_version_id = v_draft.id AND field_id = (v_link ->> 'field_id')::uuid;
    ELSE
      DELETE FROM api.dataset_schema_version_fields
       WHERE schema_version_id = v_draft.id AND field_id = (v_link ->> 'field_id')::uuid;
    END IF;
  ELSE
    UPDATE api.dataset_schema_version_fields
       SET quantity = CASE WHEN p_patch ? 'quantity' THEN nullif(p_patch -> 'quantity', 'null'::jsonb) ELSE quantity END,
           description = CASE WHEN p_patch ? 'description' THEN p_patch ->> 'description' ELSE description END
     WHERE schema_version_id = v_draft.id AND field_id = p_field_id;
  END IF;
  UPDATE api.dataset_schema_versions SET revision = revision + 1, updated_at = now() WHERE id = v_draft.id;
  RETURN v_draft.version;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_write_dataset_column(uuid, uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_write_dataset_column(uuid, uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.apply_data_check_fix(p_check text, p_subject_id uuid, p_value text DEFAULT NULL) RETURNS api.data_check_fixes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_field api.record_field_definitions;
  v_now internal.data_check_field;
  v_col internal.data_check_dataset_field;
  v_claims jsonb := api.claim_probe();
  v_new text;
  v_before jsonb;
  v_after jsonb;
  v_version integer;
  v_row api.data_check_fixes;
  v_label text;
  v_kind text;
  v_model_name text;
  v_link jsonb;
  v_target text;
  v_dim text;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_check NOT IN ('unit_in_name', 'no_description', 'text_should_link') THEN
    RAISE EXCEPTION 'unknown check: %', p_check USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_field FROM api.record_field_definitions
   WHERE id = p_subject_id AND workspace_id = v_ws FOR UPDATE;
  IF v_field.id IS NOT NULL THEN
    IF v_field.lifecycle <> 'active' THEN
      RAISE EXCEPTION 'only a field in use can be fixed here' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_now FROM internal.data_check_fields(v_ws) f WHERE f.id = v_field.id;
    IF v_now.id IS NULL THEN
      RAISE EXCEPTION 'only a field in use can be fixed here' USING ERRCODE = '22023';
    END IF;
    v_label := v_now.label; v_kind := v_now.kind; v_model_name := v_now.model_name;
  ELSE
    SELECT * INTO v_col FROM internal.data_check_dataset_fields(v_ws) f WHERE f.field_id = p_subject_id;
    IF v_col.field_id IS NULL THEN
      RAISE EXCEPTION 'field not found' USING ERRCODE = 'P0002';
    END IF;
    PERFORM 1 FROM api.dataset_schema_definitions WHERE id = v_col.schema_id FOR UPDATE;
    v_label := v_col.label; v_kind := v_col.schema_key; v_model_name := v_col.schema_name;
  END IF;

  IF p_check = 'unit_in_name' THEN
    IF coalesce(v_now.logical_type, v_col.logical_type) NOT IN ('integer', 'decimal') THEN
      RAISE EXCEPTION 'only a number field has a unit' USING ERRCODE = '22023';
    END IF;
    IF v_now.id IS NOT NULL AND (v_now.unit IS NOT NULL OR v_now.quantity IS NOT NULL OR v_now.latest_unit IS NOT NULL)
       OR v_col.field_id IS NOT NULL AND (v_col.quantity IS NOT NULL OR v_col.latest_quantity IS NOT NULL) THEN
      RAISE EXCEPTION 'this field already has a unit, or one is waiting in a draft' USING ERRCODE = '22023';
    END IF;
    v_new := coalesce(nullif(btrim(p_value), ''), internal.data_check_unit_in_label(v_label));
    IF v_new IS NULL THEN
      RAISE EXCEPTION 'the name has no unit in it; say which unit to set' USING ERRCODE = '22023';
    END IF;
    IF length(v_new) > 40 THEN
      RAISE EXCEPTION 'a unit is up to 40 characters' USING ERRCODE = '22023';
    END IF;
    IF v_col.field_id IS NOT NULL THEN
      SELECT r.dimension INTO v_dim FROM internal.lab_unit_resolve(v_new) r;
      v_before := jsonb_build_object('quantity', NULL);
      v_after := jsonb_build_object('quantity', jsonb_build_object(
        'kind', 'quantity', 'symbol', v_new,
        'dimension', CASE WHEN v_dim IS NULL OR v_dim LIKE 'unit:%' THEN v_new ELSE v_dim END,
        'storageUnit', v_new));
    ELSE
      v_before := jsonb_build_object('unit', NULL);
      v_after := jsonb_build_object('unit', jsonb_build_object('symbol', v_new));
    END IF;
  ELSIF p_check = 'no_description' THEN
    IF v_now.description IS NOT NULL OR v_now.latest_description IS NOT NULL
       OR v_col.description IS NOT NULL OR v_col.latest_description IS NOT NULL THEN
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
    IF coalesce(v_now.logical_type, v_col.logical_type) <> 'text' THEN
      RAISE EXCEPTION 'only a text field can get a link' USING ERRCODE = '22023';
    END IF;
    v_target := coalesce(nullif(btrim(p_value), ''),
                         CASE WHEN v_now.id IS NOT NULL THEN internal.data_check_link_target(v_ws, v_label, v_kind)
                              ELSE internal.data_check_link_target(v_ws, v_label, NULL) END);
    IF v_target IS NULL THEN
      RAISE EXCEPTION 'the name does not point at a record type; say which one to link to' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM api.model_kinds WHERE key = v_target)
       AND NOT EXISTS (SELECT 1 FROM api.record_models WHERE workspace_id = v_ws AND key = v_target) THEN
      RAISE EXCEPTION 'no record type called %', v_target USING ERRCODE = '22023';
    END IF;
    v_before := '{}'::jsonb;
  END IF;

  IF p_check = 'text_should_link' THEN
    IF v_now.id IS NOT NULL THEN
      v_link := internal.data_check_add_link_field(v_field, v_target, 'Data check: add a link to ' || v_label);
      v_version := (v_link ->> 'version')::integer;
    ELSE
      v_link := jsonb_build_object('field_id', gen_random_uuid(), 'field_name', left(v_col.key, 56) || '_link',
                                   'label', left(v_col.label, 190) || ' link');
      IF EXISTS (SELECT 1 FROM api.dataset_schema_version_fields f
                  JOIN api.dataset_schema_versions v ON v.id = f.schema_version_id
                 WHERE v.schema_id = v_col.schema_id AND f.key = v_link ->> 'field_name' AND f.lifecycle = 'active') THEN
        RAISE EXCEPTION 'a column called % is already there', v_link ->> 'field_name' USING ERRCODE = '22023';
      END IF;
      v_version := internal.data_check_write_dataset_column(v_col.schema_id, v_col.field_id, jsonb_build_object('add_link', jsonb_build_object(
        'field_id', v_link ->> 'field_id', 'key', v_link ->> 'field_name', 'label', v_link ->> 'label',
        'relationship', jsonb_build_object('target', jsonb_build_object('kind', 'model', 'modelKey', v_target), 'cardinality', 'one'))));
    END IF;
    v_after := jsonb_build_object('link', jsonb_build_object(
      'field_id', v_link ->> 'field_id', 'field_name', v_link ->> 'field_name', 'label', v_link ->> 'label', 'target', v_target));
  ELSIF v_col.field_id IS NOT NULL THEN
    v_version := internal.data_check_write_dataset_column(v_col.schema_id, v_col.field_id, v_after);
  ELSE
    v_version := internal.data_check_write_field(
      v_field, v_after,
      'Data check: ' || CASE p_check WHEN 'unit_in_name' THEN 'set the unit of ' ELSE 'describe ' END || v_label);
  END IF;

  INSERT INTO api.data_check_fixes (workspace_id, check_key, subject_id, before, after, model_version, applied_by_user_id, applied_by_credential_id)
  VALUES (v_ws, p_check, p_subject_id, v_before, v_after, v_version, v_claims->>'sub', nullif(v_claims->>'credential_id', '')::uuid)
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'data_check_fix', v_row.id, 'create', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('model_key', v_kind, 'model_name', v_model_name, 'field_label', v_label));
  RETURN v_row;
END $$;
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

  IF v_row.check_key = 'text_should_link' THEN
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
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.dismiss_data_check(p_check text, p_subject_id uuid) RETURNS api.data_check_dismissals
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_claims jsonb := api.claim_probe();
  v_row api.data_check_dismissals;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_check NOT IN ('unit_in_name', 'no_description', 'text_should_link') THEN
    RAISE EXCEPTION 'unknown check: %', p_check USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.record_field_definitions WHERE id = p_subject_id AND workspace_id = v_ws)
     AND NOT EXISTS (SELECT 1 FROM internal.data_check_dataset_fields(v_ws) f WHERE f.field_id = p_subject_id) THEN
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

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('data_check_report', '{"operation":"data_check_report","rpc":"data_check_report","label":"Check the lab’s setup for good data","description":"Looks at every record field and dataset column in use and lists what could be better for the data: a unit that sits only in a number field’s name (`IC50 (nM)`), a field that never says what it means, and a text field named after a record type that could be a link. Each finding names its field and record type, says what is wrong in a line, and carries a `suggestion` (the unit, a starting description, or the record type to link to) that the matching fix would write. `subject_kind` says whether it is a `model_field` or a `dataset_column`. A finding whose fix already waits in a draft version of its record type has `draft_version` set; one someone dismissed has `dismissed: true`. `open` counts the findings still to look at, `in_draft` those waiting for a draft to be published, `dismissed` the dismissed ones, and `summary` the fields checked, how many numbers have a unit and how many fields have a description. Changes nothing.","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_data_check_fix', '{"operation":"apply_data_check_fix","rpc":"apply_data_check_fix","label":"Fix a finding of the data check","description":"Fixes one finding. `unit_in_name` sets the field’s unit (`p_value` or, if left out, the unit written in its name); `no_description` sets its description to `p_value`; `text_should_link` adds a link field beside the text field, to the record type in `p_value` or the one in its name, and leaves the text and its values alone. It only fills in what is empty: a unit or description someone wrote is never replaced, and no stored value changes. A built-in kind such as a sample changes at once. A record type the lab made, or a dataset schema, changes only in a draft version (`model_version` says which), because publishing a version is a review step that is never skipped; publish it from the record type’s page. Returns the fix with the `before` and `after`; give its `id` to `undo_data_check_fix` to put it back. Needs to edit the schema. Sends `data_check.fixed`.","arguments":[{"name":"p_check","type":"text","required":true,"nullable":false},{"name":"p_subject_id","type":"uuid","required":true,"nullable":false},{"name":"p_value","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
