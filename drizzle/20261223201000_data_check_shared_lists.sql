-- The data check also finds a species, tissue, cell type, cell line, strain or
-- organism that is typed in by hand, or whose choices live only on one field, and
-- offers a shared list. A text field keeps its text and its values; the list comes
-- in as a new choice field beside it, filled in from the values already there.
-- A field that already has choices starts to use a shared list made from them, so
-- no stored value changes.

ALTER TABLE api.data_check_fixes DROP CONSTRAINT chk_data_check_fixes_key;
--> statement-breakpoint
ALTER TABLE api.data_check_fixes ADD CONSTRAINT chk_data_check_fixes_key
    CHECK (check_key IN ('unit_in_name', 'no_description', 'text_should_link', 'share_choices'));
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals DROP CONSTRAINT chk_data_check_dismissals_key;
--> statement-breakpoint
ALTER TABLE api.data_check_dismissals ADD CONSTRAINT chk_data_check_dismissals_key
    CHECK (check_key IN ('unit_in_name', 'no_description', 'text_should_link', 'share_choices'));
--> statement-breakpoint

-- What a field's name says the list would hold, or NULL.
CREATE FUNCTION internal.data_check_share_topic(p_label text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE
    WHEN lower(p_label) ~ '(^|[^a-z])cell[ _-]?type([^a-z]|$)' THEN 'cell type'
    WHEN lower(p_label) ~ '(^|[^a-z])cell[ _-]?line([^a-z]|$)' THEN 'cell line'
    WHEN lower(p_label) ~ '(^|[^a-z])species([^a-z]|$)' THEN 'species'
    WHEN lower(p_label) ~ '(^|[^a-z])organism([^a-z]|$)' THEN 'organism'
    WHEN lower(p_label) ~ '(^|[^a-z])tissue([^a-z]|$)' THEN 'tissue'
    WHEN lower(p_label) ~ '(^|[^a-z])strain([^a-z]|$)' THEN 'strain'
  END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_share_topic(text) OWNER TO migrator;
--> statement-breakpoint

-- Where a field with choices takes them from, as last published: a built-in
-- kind's field row, or the published snapshot of a record type the lab made.
CREATE FUNCTION internal.data_check_field_source(p_field_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(
    (SELECT f -> 'category_source'
       FROM (SELECT DISTINCT ON (v.model_id) v.definition
               FROM api.record_model_versions v
               JOIN api.record_field_definitions d ON d.id = p_field_id
               JOIN api.record_models m ON m.id = v.model_id AND m.workspace_id = d.workspace_id AND m.key = d.kind
              WHERE v.lifecycle = 'published'
              ORDER BY v.model_id, v.version DESC) l
      CROSS JOIN LATERAL jsonb_array_elements(l.definition -> 'fields') f
      WHERE f ->> 'id' = p_field_id::text LIMIT 1),
    (SELECT d.category_source FROM api.record_field_definitions d WHERE d.id = p_field_id))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_field_source(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_field_source(uuid) FROM PUBLIC;
--> statement-breakpoint

-- The patch of the field writer may now change where choices come from.
CREATE OR REPLACE FUNCTION internal.data_check_write_field(p_field api.record_field_definitions, p_patch jsonb, p_reason text) RETURNS integer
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
         category_source = CASE WHEN p_patch ? 'category_source' THEN p_patch -> 'category_source' ELSE category_source END,
         updated_at = now()
   WHERE id = p_field.id;
  RETURN NULL;
END $$;
--> statement-breakpoint

-- Makes a field use a shared list, and returns what was done:
-- {version, before_source, mode, list_id, list_key, list_created, field_id, field_name, label, copied_ids}.
-- A field with choices gets a list made from them and starts to use it. A text
-- field keeps its text: a new choice field using the list comes next to it, the
-- list holds the values already used, and a built-in kind's records get the
-- matching choice filled in.
CREATE FUNCTION internal.data_check_share_choices(p_field api.record_field_definitions, p_topic text, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := p_field.workspace_id;
  v_key text := replace(p_topic, ' ', '_');
  v_label text := upper(left(p_topic, 1)) || substr(p_topic, 2);
  v_list api.term_lists;
  v_created boolean := false;
  v_source jsonb := internal.data_check_field_source(p_field.id);
  v_cat jsonb;
  v_name text := left(p_field.field_name, 58) || '_list';
  v_new_label text := left(p_field.label, 180) || ' (list)';
  v_id uuid := gen_random_uuid();
  v_draft api.record_model_versions;
  v_fields jsonb;
  v_order integer;
  v_options jsonb;
  v_copied jsonb := '[]'::jsonb;
  v_version integer;
BEGIN
  SELECT * INTO v_list FROM api.term_lists WHERE workspace_id = v_ws AND key = v_key;
  IF p_field.logical_type = 'category' THEN
    IF v_list.id IS NOT NULL THEN
      RAISE EXCEPTION 'a shared list called % already exists; use it from the field’s page', v_key USING ERRCODE = '22023';
    END IF;
    v_list := api.create_term_list_from_options(p_field.id, v_key, v_label, 'Made from the choices of ' || p_field.label || '.');
    v_cat := jsonb_build_object('kind', 'vocabulary', 'vocabularyId', v_list.id);
    v_version := internal.data_check_write_field(p_field, jsonb_build_object('category_source', v_cat), p_reason);
    RETURN jsonb_build_object('version', v_version, 'before_source', coalesce(v_source, jsonb_build_object('kind', 'embedded')),
      'mode', 'use_list', 'list_id', v_list.id, 'list_key', v_list.key, 'list_created', true);
  END IF;

  IF v_list.id IS NULL THEN
    v_list := api.create_term_list(v_key, v_label, 'The ' || p_topic || ' used in the lab.');
    v_created := true;
    -- The values people already typed, when there are few enough to be a list.
    IF (SELECT count(DISTINCT lower(btrim(r.custom_fields ->> p_field.field_name))) FROM api.records r
         WHERE r.workspace_id = v_ws AND r.kind = p_field.kind AND r.deleted_at IS NULL
           AND length(btrim(coalesce(r.custom_fields ->> p_field.field_name, ''))) BETWEEN 1 AND 60) <= 40 THEN
      INSERT INTO api.term_list_terms (term_list_id, workspace_id, key, label, display_order)
      SELECT v_list.id, v_ws, k, lbl, row_number() OVER (ORDER BY lbl)
        FROM (SELECT DISTINCT ON (k) k, lbl
                FROM (SELECT trim(both '_' from regexp_replace(lower(btrim(r.custom_fields ->> p_field.field_name)), '[^a-z0-9]+', '_', 'g')) AS k,
                             btrim(r.custom_fields ->> p_field.field_name) AS lbl
                        FROM api.records r
                       WHERE r.workspace_id = v_ws AND r.kind = p_field.kind AND r.deleted_at IS NULL
                         AND length(btrim(coalesce(r.custom_fields ->> p_field.field_name, ''))) BETWEEN 1 AND 60) s
               WHERE k <> '' ORDER BY k, lbl) d
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  v_cat := jsonb_build_object('kind', 'vocabulary', 'vocabularyId', v_list.id);

  v_draft := internal.data_check_model_draft(v_ws, p_field.kind, p_reason);
  IF v_draft.id IS NOT NULL THEN
    IF v_draft.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('field_name', v_name)) THEN
      RAISE EXCEPTION 'a field called % is already there', v_name USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(max((f ->> 'display_order')::integer), 0) + 1 INTO v_order
      FROM jsonb_array_elements(v_draft.definition -> 'fields') f;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'key', t.key, 'label', t.label,
             'lifecycle', t.lifecycle, 'displayOrder', t.display_order) ORDER BY t.display_order, t.key), '[]'::jsonb)
      INTO v_options FROM api.term_list_terms t WHERE t.term_list_id = v_list.id;
    v_fields := (v_draft.definition -> 'fields') || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'field_name', v_name, 'label', v_new_label, 'logical_type', 'category', 'nullable', true,
      'validation', '{}'::jsonb, 'lifecycle', 'active', 'cardinality', 'one', 'display_order', v_order,
      'unit', NULL, 'default_value', NULL, 'options', v_options, 'category_source', v_cat,
      'section', p_field.section, 'description', 'Pick the ' || p_topic || ' from the shared list.'));
    v_draft := api.replace_record_model_version_definition(
      v_draft.id, v_draft.revision, v_draft.definition || jsonb_build_object('fields', v_fields),
      coalesce(nullif(v_draft.reason, ''), p_reason));
    v_version := v_draft.version;
  ELSE
    IF EXISTS (SELECT 1 FROM api.record_field_definitions WHERE workspace_id = v_ws AND kind = p_field.kind AND field_name = v_name) THEN
      RAISE EXCEPTION 'a field called % is already there', v_name USING ERRCODE = '22023';
    END IF;
    INSERT INTO api.record_field_definitions
      (id, workspace_id, kind, field_name, label, display_order, logical_type, nullable, validation, lifecycle,
       created_by_user_id, section, cardinality, show_in_list, ask_on_create, description, category_source)
    VALUES (v_id, v_ws, p_field.kind, v_name, v_new_label,
            (SELECT coalesce(max(display_order), 0) + 1 FROM api.record_field_definitions WHERE workspace_id = v_ws AND kind = p_field.kind),
            'category', true, '{}'::jsonb, 'active', api.current_user_id(), p_field.section, 'one', false, false,
            'Pick the ' || p_topic || ' from the shared list.', v_cat);
    WITH upd AS (
      UPDATE api.records r
         SET custom_fields = r.custom_fields || jsonb_build_object(v_name, t.key)
        FROM api.term_list_terms t
       WHERE t.term_list_id = v_list.id AND t.lifecycle = 'active'
         AND r.workspace_id = v_ws AND r.kind = p_field.kind AND r.deleted_at IS NULL AND r.locked_at IS NULL
         AND lower(btrim(r.custom_fields ->> p_field.field_name)) = lower(t.label)
         AND r.custom_fields ->> v_name IS NULL
      RETURNING r.id)
    SELECT coalesce(jsonb_agg(id), '[]'::jsonb) INTO v_copied FROM upd;
    v_version := NULL;
  END IF;
  RETURN jsonb_build_object('version', v_version, 'before_source', NULL, 'mode', 'new_field',
    'list_id', v_list.id, 'list_key', v_list.key, 'list_created', v_created,
    'field_id', v_id, 'field_name', v_name, 'label', v_new_label, 'copied_ids', v_copied);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.data_check_share_choices(api.record_field_definitions, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.data_check_share_choices(api.record_field_definitions, text, text) FROM PUBLIC;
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
           internal.data_check_share_topic(f.label) AS share_topic,
           CASE WHEN f.logical_type = 'category' THEN internal.data_check_field_source(f.id) END AS source,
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
    SELECT 'share_choices', 'model_field', f.id, f.kind, f.kind, f.model_name, f.field_name, f.label, f.display_order,
           CASE WHEN f.logical_type = 'text'
                THEN 'The ' || f.share_topic || ' is typed in by hand. A shared list keeps it the same everywhere.'
                ELSE 'Its choices live only on this field. A shared list can be reused and linked to public terms.' END,
           f.share_topic, NULL::boolean,
           (SELECT m.version FROM api.record_model_versions m
              JOIN api.record_models rm ON rm.id = m.model_id
             WHERE rm.workspace_id = v_ws AND rm.key = f.kind AND m.lifecycle = 'draft'
               AND (CASE WHEN f.logical_type = 'text'
                         THEN m.definition -> 'fields' @> jsonb_build_array(jsonb_build_object('field_name', f.field_name || '_list'))
                         ELSE EXISTS (SELECT 1 FROM jsonb_array_elements(m.definition -> 'fields') x
                                       WHERE x ->> 'id' = f.id::text AND x -> 'category_source' ->> 'kind' = 'vocabulary') END)
             ORDER BY m.version DESC LIMIT 1),
           f.versioned
      FROM fields f
     WHERE f.share_topic IS NOT NULL
       AND ((f.logical_type = 'text'
             AND NOT EXISTS (SELECT 1 FROM internal.data_check_fields(v_ws) g
                              WHERE g.kind = f.kind AND g.field_name = f.field_name || '_list'))
            OR (f.logical_type = 'category' AND coalesce(f.source ->> 'kind', 'embedded') <> 'vocabulary'))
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
           'field_type', coalesce((SELECT x.logical_type FROM fields x WHERE x.id = r.id LIMIT 1), (SELECT x.logical_type FROM dfields x WHERE x.field_id = r.id LIMIT 1)),
           'dismissed', EXISTS (SELECT 1 FROM api.data_check_dismissals d
                                 WHERE d.workspace_id = v_ws AND d.check_key = r.check_key AND d.subject_id = r.id)
         ) ORDER BY r.subject_kind DESC, r.model_name, r.display_order,
                    CASE r.check_key WHEN 'unit_in_name' THEN 0 WHEN 'text_should_link' THEN 1 WHEN 'share_choices' THEN 2 ELSE 3 END), '[]'::jsonb)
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
  v_topic text;
  v_share jsonb;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_check NOT IN ('unit_in_name', 'no_description', 'text_should_link', 'share_choices') THEN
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
  ELSIF p_check = 'share_choices' THEN
    IF v_now.id IS NULL THEN
      RAISE EXCEPTION 'only a record field can use a shared list here' USING ERRCODE = '22023';
    END IF;
    IF v_now.logical_type NOT IN ('text', 'category') THEN
      RAISE EXCEPTION 'only a text field or a field with choices can use a shared list' USING ERRCODE = '22023';
    END IF;
    v_topic := internal.data_check_share_topic(v_label);
    IF v_topic IS NULL THEN
      RAISE EXCEPTION 'the name does not say what the list would hold' USING ERRCODE = '22023';
    END IF;
    v_before := '{}'::jsonb;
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

  IF p_check = 'share_choices' THEN
    v_share := internal.data_check_share_choices(v_field, v_topic, 'Data check: share the choices of ' || v_label);
    v_version := (v_share ->> 'version')::integer;
    v_before := jsonb_build_object('category_source', v_share -> 'before_source');
    v_after := jsonb_build_object('share', v_share - 'version' - 'before_source');
  ELSIF p_check = 'text_should_link' THEN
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
      IF internal.data_check_field_source(v_field.id) ->> 'vocabularyId' IS DISTINCT FROM v_share ->> 'list_id' THEN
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
  IF p_check NOT IN ('unit_in_name', 'no_description', 'text_should_link', 'share_choices') THEN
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
  ('data_check_report', '{"operation":"data_check_report","rpc":"data_check_report","label":"Check the lab’s setup for good data","description":"Looks at every record field and dataset column in use and lists what could be better for the data: a unit that sits only in a number field’s name (`IC50 (nM)`), a field that never says what it means, a text field named after a record type that could be a link, and a species, tissue, cell type, cell line, strain or organism field that could use a shared list. Each finding names its field and record type, says what is wrong in a line, and carries a `suggestion` (the unit, a starting description, the record type to link to, or what the list would hold) that the matching fix would write. `subject_kind` says whether it is a `model_field` or a `dataset_column`, and `field_type` how the field stores its value. A finding whose fix already waits in a draft version of its record type has `draft_version` set; one someone dismissed has `dismissed: true`. `open` counts the findings still to look at, `in_draft` those waiting for a draft to be published, `dismissed` the dismissed ones, and `summary` the fields checked, how many numbers have a unit and how many fields have a description. Changes nothing.","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_data_check_fix', '{"operation":"apply_data_check_fix","rpc":"apply_data_check_fix","label":"Fix a finding of the data check","description":"Fixes one finding. `unit_in_name` sets the field’s unit (`p_value` or, if left out, the unit written in its name); `no_description` sets its description to `p_value`; `text_should_link` adds a link field beside the text field, to the record type in `p_value` or the one in its name; `share_choices` makes a field use a shared list: a field with choices gets a list made from them, and a text field gets a new choice field beside it using a list (made from the values already typed, or the lab’s list of that name), with the matching choice filled in on a built-in kind’s records. It only fills in what is empty: a unit or description someone wrote is never replaced, text and its values stay, and no stored choice changes. A built-in kind such as a sample changes at once. A record type the lab made, or a dataset schema, changes only in a draft version (`model_version` says which), because publishing a version is a review step that is never skipped; publish it from the record type’s page. Returns the fix with the `before` and `after`; give its `id` to `undo_data_check_fix` to put it back. Needs to edit the schema. Sends `data_check.fixed`.","arguments":[{"name":"p_check","type":"text","required":true,"nullable":false},{"name":"p_subject_id","type":"uuid","required":true,"nullable":false},{"name":"p_value","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
