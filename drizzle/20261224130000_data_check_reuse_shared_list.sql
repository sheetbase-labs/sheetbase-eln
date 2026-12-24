-- Doing a shared-list fix again after it was undone failed, because the list the
-- first run made is still there. A field with choices now uses a list of that name
-- when it already holds every choice the field has.


-- Makes a field use a shared list, and returns what was done:
-- {version, before_source, mode, list_id, list_key, list_created, field_id, field_name, label, copied_ids}.
-- A field with choices gets a list made from them and starts to use it. A text
-- field keeps its text: a new choice field using the list comes next to it, the
-- list holds the values already used, and a built-in kind's records get the
-- matching choice filled in.
CREATE OR REPLACE FUNCTION internal.data_check_share_choices(p_field api.record_field_definitions, p_topic text, p_reason text) RETURNS jsonb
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
      -- A list of that name is already there (an earlier fix made it and was
      -- undone, or the lab made it). Use it when it holds every choice the field has.
      IF EXISTS (SELECT 1 FROM api.model_field_options o
                  WHERE o.definition_id = p_field.id AND o.lifecycle = 'active'
                    AND NOT EXISTS (SELECT 1 FROM api.term_list_terms t WHERE t.term_list_id = v_list.id AND t.key = o.key)) THEN
        RAISE EXCEPTION 'a shared list called % already exists and does not hold all of this field’s choices', v_key USING ERRCODE = '22023';
      END IF;
      v_created := false;
    ELSE
      v_list := api.create_term_list_from_options(p_field.id, v_key, v_label, 'Made from the choices of ' || p_field.label || '.');
      v_created := true;
    END IF;
    v_cat := jsonb_build_object('kind', 'vocabulary', 'vocabularyId', v_list.id);
    v_version := internal.data_check_write_field(p_field, jsonb_build_object('category_source', v_cat), p_reason);
    RETURN jsonb_build_object('version', v_version, 'before_source', coalesce(v_source, jsonb_build_object('kind', 'embedded')),
      'mode', 'use_list', 'list_id', v_list.id, 'list_key', v_list.key, 'list_created', v_created);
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
