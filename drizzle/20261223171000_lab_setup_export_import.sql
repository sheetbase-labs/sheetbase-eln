-- Export and import a lab's setup.
--
-- A setup file carries what a lab built on top of Sheetbase, never the lab's
-- own data: sheet layouts, record types with their fields, rules and link
-- rules, record workflows, notebook templates and pipelines. Everything in the
-- file is named by its stable key, never a database id, and importing it twice
-- changes nothing the second time. Importing never deletes, never changes the
-- type of a field and never overwrites silently: the preview names every
-- difference and the admin chooses per item what to take.
--
-- The format is written down in docs/api/setup-file-api.md (format
-- `sheetbase-setup`, formatVersion 1). Plugins that bring their own setup read
-- and apply the same document through the same two functions.

-- Change events about an import.
DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  IF position('''lab_setup''' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''lab_setup''::text]');
    EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
    EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
  END IF;
END $$;
--> statement-breakpoint

-- An object without its null members, one level deep. Values inside members
-- keep their nulls so a configuration is carried exactly as it is stored.
CREATE FUNCTION internal.lab_setup_drop_nulls(p_object jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    FROM jsonb_each(p_object) e
   WHERE e.value <> 'null'::jsonb
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_drop_nulls(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_drop_nulls(jsonb) FROM PUBLIC;
--> statement-breakpoint

-- One field of a record type as the setup file writes it. The input is a field
-- of a record type version (or a row of record_field_definitions with its
-- options under `options`).
CREATE FUNCTION internal.lab_setup_field(p_field jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT internal.lab_setup_drop_nulls(jsonb_build_object(
    'name', p_field->>'field_name',
    'label', p_field->>'label',
    'type', p_field->>'logical_type',
    'required', NOT coalesce((p_field->>'nullable')::boolean, true),
    'description', nullif(p_field->>'description', ''),
    'section', nullif(p_field->>'section', ''),
    'unit', nullif(p_field->'unit', 'null'::jsonb),
    'quantity', nullif(p_field->'quantity', 'null'::jsonb),
    'validation', CASE WHEN p_field->'validation' IS NULL OR p_field->'validation' IN ('{}'::jsonb, 'null'::jsonb) THEN NULL ELSE p_field->'validation' END,
    'default', nullif(p_field->'default_value', 'null'::jsonb),
    'cardinality', CASE WHEN coalesce(p_field->>'cardinality', 'one') = 'one' THEN NULL ELSE p_field->>'cardinality' END,
    'showInList', coalesce((p_field->>'show_in_list')::boolean, false),
    'askOnCreate', coalesce((p_field->>'ask_on_create')::boolean, true),
    'relationship', nullif(p_field->'relationship', 'null'::jsonb),
    -- A field that uses a lab-wide term list names it by key; it carries no
    -- choices of its own.
    'termList', (SELECT tl.key FROM api.term_lists tl
                  WHERE p_field->'category_source'->>'kind' = 'vocabulary'
                    AND tl.id::text = p_field->'category_source'->>'vocabularyId'),
    'options', CASE WHEN p_field->'category_source'->>'kind' = 'vocabulary' THEN NULL ELSE (
      SELECT jsonb_agg(jsonb_build_object('key', o->>'key', 'label', o->>'label')
                       ORDER BY coalesce((o->>'displayOrder')::integer, 0), o->>'key')
        FROM jsonb_array_elements(coalesce(p_field->'options', '[]'::jsonb)) o
       WHERE coalesce(o->>'lifecycle', 'active') = 'active'
    ) END
  ))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_field(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_field(jsonb) FROM PUBLIC;
--> statement-breakpoint

-- The items of one section, sorted by key, as the file writes them.
CREATE FUNCTION internal.lab_setup_section(p_workspace_id uuid, p_section text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_items jsonb;
BEGIN
  IF p_section = 'sheetLayouts' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', d.key, 'name', d.name, 'description', d.description,
             'configuration', v.configuration)) ORDER BY d.key), '[]'::jsonb)
      INTO v_items
      FROM api.sheet_definitions d
      JOIN LATERAL (SELECT sv.configuration FROM api.sheet_definition_versions sv
                     WHERE sv.definition_id = d.id AND sv.lifecycle = 'published'
                     ORDER BY sv.version DESC LIMIT 1) v ON true
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active';

  ELSIF p_section = 'termLists' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', l.key, 'label', l.label, 'description', l.description,
             'terms', (SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                         'key', t.key, 'label', t.label, 'description', t.description,
                         'ontology', CASE WHEN t.ontology IS NULL THEN NULL
                           ELSE internal.lab_setup_drop_nulls(jsonb_build_object(
                             'source', t.ontology, 'id', t.short_form, 'uri', t.iri, 'label', t.ontology_label)) END))
                         ORDER BY t.display_order, t.key), '[]'::jsonb)
                         FROM api.term_list_terms t WHERE t.term_list_id = l.id AND t.lifecycle = 'active')))
             ORDER BY l.key), '[]'::jsonb)
      INTO v_items
      FROM api.term_lists l
     WHERE l.workspace_id = p_workspace_id AND l.lifecycle = 'active';

  ELSIF p_section = 'recordTypes' THEN
    WITH RECURSIVE tree AS (
      SELECT m.*, 0 AS depth FROM api.record_models m
       WHERE m.workspace_id = p_workspace_id
         AND (m.parent_key IS NULL OR NOT EXISTS (SELECT 1 FROM api.record_models pm
                                                   WHERE pm.workspace_id = m.workspace_id AND pm.key = m.parent_key))
      UNION ALL
      SELECT c.*, t.depth + 1 FROM api.record_models c
        JOIN tree t ON t.workspace_id = c.workspace_id AND t.key = c.parent_key
    ), published AS (
      SELECT t.*, v.definition
        FROM tree t
        JOIN LATERAL (SELECT mv.definition FROM api.record_model_versions mv
                       WHERE mv.model_id = t.id AND mv.lifecycle = 'published'
                       ORDER BY mv.version DESC LIMIT 1) v ON true
    ), custom AS (
      SELECT p.depth, p.key,
             internal.lab_setup_drop_nulls(jsonb_build_object(
               'key', p.key, 'name', p.name, 'prefix', p.identifier_prefix,
               'description', p.description, 'parent', p.parent_key,
               'registry', CASE WHEN p.is_registry THEN internal.lab_setup_drop_nulls(jsonb_build_object(
                  'keyFields', to_jsonb(p.registry_key_fields),
                  'sequenceField', p.registry_sequence_field,
                  'lotKind', p.registry_lot_kind)) ELSE NULL END,
               'fields', (SELECT coalesce(jsonb_agg(internal.lab_setup_field(f)
                                  ORDER BY coalesce((f->>'display_order')::integer, 0), f->>'field_name'), '[]'::jsonb)
                            FROM jsonb_array_elements(p.definition->'fields') f
                           WHERE coalesce(f->>'lifecycle', 'active') = 'active'),
               'rules', (SELECT jsonb_agg(jsonb_build_object('name', r.name, 'fields', to_jsonb(r.field_keys),
                                  'condition', r.condition, 'effect', r.effect, 'message', r.message) ORDER BY r.name)
                           FROM api.model_rules r WHERE r.workspace_id = p_workspace_id AND r.model_key = p.key),
               'links', (SELECT jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                                  'type', l.link_type, 'target', l.target_model_key,
                                  'min', l.min_links, 'max', l.max_links, 'label', l.label))
                                  ORDER BY l.link_type, l.target_model_key)
                           FROM api.model_relationship_rules l WHERE l.workspace_id = p_workspace_id AND l.source_model_key = p.key)
             )) AS item
        FROM published p
    ), builtin AS (
      SELECT 0 AS depth, d.kind AS key,
             jsonb_build_object('key', d.kind, 'builtIn', true,
               'fields', jsonb_agg(internal.lab_setup_field(to_jsonb(d) || jsonb_build_object('options',
                    coalesce((SELECT jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label,
                                       'displayOrder', o.display_order, 'lifecycle', o.lifecycle))
                                FROM api.model_field_options o WHERE o.definition_id = d.id), '[]'::jsonb)))
                    ORDER BY d.display_order, d.field_name)) AS item
        FROM api.record_field_definitions d
       WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active'
         AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = d.workspace_id AND m.key = d.kind)
       GROUP BY d.kind
    )
    SELECT coalesce(jsonb_agg(u.item ORDER BY u.depth, u.key), '[]'::jsonb) INTO v_items
      FROM (SELECT * FROM custom UNION ALL SELECT * FROM builtin) u;

  ELSIF p_section = 'workflows' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', coalesce(w.kind, '_default'),
             'statuses', (SELECT jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
                            'key', s.key, 'label', s.label, 'category', s.category,
                            'initial', s.is_initial, 'setBy', s.set_by)) ORDER BY s.position)
                            FROM api.record_workflow_statuses s WHERE s.workflow_id = w.id),
             'needsReview', w.needs_review, 'needsSignature', w.needs_signature,
             'reasonWhenBackwards', w.reason_when_backwards,
             'requiredFields', to_jsonb(w.required_fields), 'movedBy', w.moved_by))
             ORDER BY coalesce(w.kind, '')), '[]'::jsonb)
      INTO v_items
      FROM api.record_workflows w
     WHERE w.workspace_id = p_workspace_id;

  ELSIF p_section = 'templates' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', t.key, 'name', t.name, 'description', t.description,
             'configuration', CASE WHEN jsonb_typeof(v.configuration->'placements') = 'array' THEN
               jsonb_set(v.configuration, '{placements}', (
                 SELECT coalesce(jsonb_agg(
                   CASE WHEN p ? 'definitionVersionId' THEN
                     (p - 'definitionVersionId') || jsonb_build_object('layout', (
                        SELECT sd.key FROM api.sheet_definition_versions sv
                          JOIN api.sheet_definitions sd ON sd.id = sv.definition_id
                         WHERE sv.id = (p->>'definitionVersionId')::uuid))
                   ELSE p END ORDER BY ord), '[]'::jsonb)
                   FROM jsonb_array_elements(v.configuration->'placements') WITH ORDINALITY AS pl(p, ord)))
               ELSE v.configuration END)) ORDER BY t.key), '[]'::jsonb)
      INTO v_items
      FROM api.notebook_templates t
      JOIN LATERAL (SELECT tv.configuration FROM api.notebook_template_versions tv
                     WHERE tv.template_id = t.id AND tv.lifecycle = 'published'
                     ORDER BY tv.version DESC LIMIT 1) v ON true
     WHERE t.workspace_id = p_workspace_id AND t.lifecycle = 'active';

  ELSIF p_section = 'pipelines' THEN
    SELECT coalesce(jsonb_agg(internal.lab_setup_drop_nulls(jsonb_build_object(
             'key', d.key, 'name', d.name, 'description', d.description,
             'configuration', CASE WHEN jsonb_typeof(v.configuration->'steps') = 'array' THEN
               -- People and subscriptions of this lab stay behind.
               jsonb_set(v.configuration, '{steps}', (
                 SELECT coalesce(jsonb_agg((s #- '{ask,askedUserIds}') #- '{notify,subscriptionId}' ORDER BY ord), '[]'::jsonb)
                   FROM jsonb_array_elements(v.configuration->'steps') WITH ORDINALITY AS st(s, ord)))
               ELSE v.configuration END)) ORDER BY d.key), '[]'::jsonb)
      INTO v_items
      FROM api.pipeline_definitions d
      JOIN LATERAL (SELECT pv.configuration FROM api.pipeline_definition_versions pv
                     WHERE pv.definition_id = d.id AND pv.lifecycle IN ('published', 'draft')
                     ORDER BY pv.version DESC LIMIT 1) v ON true
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active';

  ELSE
    RAISE EXCEPTION 'unknown setup section %', p_section USING ERRCODE = 'SB071';
  END IF;

  RETURN v_items;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_section(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_section(uuid, text) FROM PUBLIC;
--> statement-breakpoint

-- Export a lab's setup as one document.
CREATE FUNCTION api.export_lab_setup(p_sections text[] DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_all text[] := ARRAY['termLists', 'sheetLayouts', 'recordTypes', 'workflows', 'templates', 'pipelines'];
  v_section text;
  v_contents jsonb := '{}'::jsonb;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_sections IS NOT NULL AND cardinality(p_sections) > 0
     AND EXISTS (SELECT 1 FROM unnest(p_sections) s WHERE NOT (s = ANY(v_all))) THEN
    RAISE EXCEPTION 'unknown setup section; use one of %', array_to_string(v_all, ', ') USING ERRCODE = 'SB071';
  END IF;
  FOREACH v_section IN ARRAY v_all LOOP
    IF p_sections IS NULL OR cardinality(p_sections) = 0 OR v_section = ANY(p_sections) THEN
      v_contents := v_contents || jsonb_build_object(v_section, internal.lab_setup_section(v_ws, v_section));
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'format', 'sheetbase-setup',
    'formatVersion', 1,
    'exportedAt', to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'source', (SELECT jsonb_build_object('name', w.name) FROM api.workspaces w WHERE w.id = v_ws),
    'contents', v_contents
  );
END $$;
--> statement-breakpoint
ALTER FUNCTION api.export_lab_setup(text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.export_lab_setup(text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.export_lab_setup(text[]) TO authenticated, api_client;
--> statement-breakpoint

-- The label a person reads for an item of a section.
CREATE FUNCTION internal.lab_setup_label(p_item jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT coalesce(p_item->>'name', p_item->>'label', p_item->>'key')
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_label(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_label(jsonb) FROM PUBLIC;
--> statement-breakpoint

-- How the file's record type differs from the lab's. Each change names where
-- (`path`), what the lab has (`mine`), what the file has (`theirs`) and the
-- `effect` of taking the file: `add` (new, nothing is replaced), `update` (a
-- label, description or placement changes) or `keep` (never changed by an
-- import: a field's type, unit, checks and what a type is called).
CREATE FUNCTION internal.lab_setup_diff_record_type(p_mine jsonb, p_theirs jsonb) RETURNS jsonb
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_changes jsonb := '[]'::jsonb;
  v_prop text;
  v_field jsonb;
  v_mine_field jsonb;
  v_name text;
  v_option jsonb;
  v_effect text;
BEGIN
  IF coalesce((p_theirs->>'builtIn')::boolean, false) = false THEN
    FOREACH v_prop IN ARRAY ARRAY['name', 'prefix', 'description', 'parent'] LOOP
      IF (p_mine->v_prop) IS DISTINCT FROM (p_theirs->v_prop) THEN
        v_changes := v_changes || jsonb_build_array(jsonb_build_object(
          'path', v_prop, 'mine', p_mine->v_prop, 'theirs', p_theirs->v_prop, 'effect', 'keep'));
      END IF;
    END LOOP;
    IF (p_mine->'registry') IS DISTINCT FROM (p_theirs->'registry') THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'registry', 'mine', p_mine->'registry', 'theirs', p_theirs->'registry',
        'effect', CASE WHEN p_mine->'registry' IS NULL THEN 'add' ELSE 'keep' END));
    END IF;
  END IF;

  FOR v_field IN SELECT f FROM jsonb_array_elements(p_theirs->'fields') f LOOP
    v_name := v_field->>'name';
    SELECT m INTO v_mine_field FROM jsonb_array_elements(p_mine->'fields') m WHERE m->>'name' = v_name;
    IF v_mine_field IS NULL THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'fields.' || v_name, 'mine', NULL, 'theirs', v_field->>'label', 'effect', 'add'));
      CONTINUE;
    END IF;
    FOR v_prop IN SELECT jsonb_object_keys(v_field) UNION SELECT jsonb_object_keys(v_mine_field) LOOP
      CONTINUE WHEN v_prop IN ('name', 'options');
      IF (v_mine_field->v_prop) IS DISTINCT FROM (v_field->v_prop) THEN
        v_effect := CASE WHEN v_prop IN ('label', 'description', 'section', 'showInList', 'askOnCreate')
                         THEN 'update' ELSE 'keep' END;
        v_changes := v_changes || jsonb_build_array(jsonb_build_object(
          'path', 'fields.' || v_name || '.' || v_prop,
          'mine', v_mine_field->v_prop, 'theirs', v_field->v_prop, 'effect', v_effect));
      END IF;
    END LOOP;
    FOR v_option IN SELECT o FROM jsonb_array_elements(coalesce(v_field->'options', '[]'::jsonb)) o LOOP
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(v_mine_field->'options', '[]'::jsonb)) mo
                      WHERE mo->>'key' = v_option->>'key') THEN
        v_changes := v_changes || jsonb_build_array(jsonb_build_object(
          'path', 'fields.' || v_name || '.options.' || (v_option->>'key'),
          'mine', NULL, 'theirs', v_option->>'label', 'effect', 'add'));
      ELSIF (SELECT mo->>'label' FROM jsonb_array_elements(v_mine_field->'options') mo
              WHERE mo->>'key' = v_option->>'key') IS DISTINCT FROM (v_option->>'label') THEN
        v_changes := v_changes || jsonb_build_array(jsonb_build_object(
          'path', 'fields.' || v_name || '.options.' || (v_option->>'key'),
          'mine', (SELECT mo->>'label' FROM jsonb_array_elements(v_mine_field->'options') mo
                    WHERE mo->>'key' = v_option->>'key'),
          'theirs', v_option->>'label', 'effect', 'keep'));
      END IF;
    END LOOP;
  END LOOP;

  FOR v_field IN SELECT m FROM jsonb_array_elements(coalesce(p_mine->'fields', '[]'::jsonb)) m LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_theirs->'fields', '[]'::jsonb)) t
                    WHERE t->>'name' = v_field->>'name') THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'fields.' || (v_field->>'name'), 'mine', v_field->>'label', 'theirs', NULL, 'effect', 'keep'));
    END IF;
  END LOOP;

  FOR v_field IN SELECT r FROM jsonb_array_elements(coalesce(p_theirs->'rules', '[]'::jsonb)) r LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_mine->'rules', '[]'::jsonb)) mr
                    WHERE mr->>'name' = v_field->>'name') THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'rules.' || (v_field->>'name'), 'mine', NULL, 'theirs', v_field->>'message', 'effect', 'add'));
    ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_mine->'rules') mr WHERE mr = v_field) THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'rules.' || (v_field->>'name'), 'mine', NULL, 'theirs', v_field->>'message', 'effect', 'keep'));
    END IF;
  END LOOP;

  FOR v_field IN SELECT l FROM jsonb_array_elements(coalesce(p_theirs->'links', '[]'::jsonb)) l LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_mine->'links', '[]'::jsonb)) ml
                    WHERE ml->>'type' = v_field->>'type' AND ml->>'target' = v_field->>'target') THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'path', 'links.' || (v_field->>'type') || '.' || (v_field->>'target'),
        'mine', NULL, 'theirs', v_field->>'target', 'effect', 'add'));
    END IF;
  END LOOP;

  RETURN v_changes;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_diff_record_type(jsonb, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_diff_record_type(jsonb, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- The plan for a setup file: one entry per item with what an import would do.
-- `action` is `create` (not in the lab), `same` (already identical), `conflict`
-- (in the lab but different; `changes` lists how) or `blocked` (cannot be
-- applied here; `note` says why). `choices` lists what the admin may pick.
CREATE FUNCTION internal.lab_setup_plan(p_workspace_id uuid, p_setup jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_sections text[] := ARRAY['termLists', 'sheetLayouts', 'recordTypes', 'workflows', 'templates', 'pipelines'];
  v_section text;
  v_item jsonb;
  v_mine jsonb;
  v_mine_items jsonb;
  v_plan jsonb := '[]'::jsonb;
  v_entry jsonb;
  v_changes jsonb;
  v_note text;
  v_action text;
  v_choices jsonb;
  v_problem text;
  v_layout text;
BEGIN
  FOREACH v_section IN ARRAY v_sections LOOP
    CONTINUE WHEN jsonb_typeof(p_setup->'contents'->v_section) IS DISTINCT FROM 'array';
    v_mine_items := internal.lab_setup_section(p_workspace_id, v_section);
    FOR v_item IN SELECT i FROM jsonb_array_elements(p_setup->'contents'->v_section) i LOOP
      v_note := NULL;
      v_changes := '[]'::jsonb;
      v_choices := '["skip"]'::jsonb;
      SELECT m INTO v_mine FROM jsonb_array_elements(v_mine_items) m WHERE m->>'key' = v_item->>'key';

      IF v_item->>'key' IS NULL THEN
        v_action := 'blocked'; v_note := 'An item has no key.';
      ELSIF v_mine IS NULL AND v_section = 'recordTypes'
            AND EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = p_workspace_id AND m.key = v_item->>'key') THEN
        v_action := 'pending';
        v_note := 'Already in this lab as a draft, waiting to be published. Publish it, then import again to add its rules.';
      ELSIF v_mine IS NULL THEN
        v_action := 'create'; v_choices := '["create", "skip"]'::jsonb;
      ELSIF v_mine = v_item THEN
        v_action := 'same';
      ELSE
        v_action := 'conflict';
        IF v_section = 'recordTypes' THEN
          v_changes := internal.lab_setup_diff_record_type(v_mine, v_item);
          IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_changes) c WHERE c->>'effect' IN ('add', 'update')) THEN
            v_choices := '["skip"]'::jsonb;
          ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_changes) c WHERE c->>'effect' = 'update') THEN
            v_choices := '["add", "skip"]'::jsonb;
          ELSE
            v_choices := '["add", "update", "skip"]'::jsonb;
          END IF;
        ELSIF v_section = 'termLists' THEN
          -- Only terms the lab lacks are ever added; names already in use stay.
          SELECT coalesce(jsonb_agg(jsonb_build_object('path', 'terms.' || (t->>'key'),
                   'mine', mt->>'label', 'theirs', t->>'label',
                   'effect', CASE WHEN mt IS NULL THEN 'add' ELSE 'keep' END)), '[]'::jsonb)
            INTO v_changes
            FROM jsonb_array_elements(coalesce(v_item->'terms', '[]'::jsonb)) t
            LEFT JOIN LATERAL (SELECT m2 AS mt FROM jsonb_array_elements(coalesce(v_mine->'terms', '[]'::jsonb)) m2
                                WHERE m2->>'key' = t->>'key') x ON true
           WHERE x.mt IS NULL OR x.mt IS DISTINCT FROM t;
          IF jsonb_array_length(v_changes) = 0 THEN
            v_action := 'same';
          ELSIF EXISTS (SELECT 1 FROM jsonb_array_elements(v_changes) c WHERE c->>'effect' = 'add') THEN
            v_choices := '["add", "skip"]'::jsonb;
          ELSE
            v_choices := '["skip"]'::jsonb;
          END IF;
        ELSIF v_section = 'workflows' THEN
          v_changes := jsonb_build_array(jsonb_build_object('path', 'workflow',
            'mine', v_mine - 'key', 'theirs', v_item - 'key', 'effect', 'replace'));
          v_choices := '["update", "skip"]'::jsonb;
        ELSE
          IF (v_mine->'configuration') IS NOT DISTINCT FROM (v_item->'configuration') THEN
            v_action := 'same';
          ELSE
            v_changes := jsonb_build_array(jsonb_build_object('path', 'configuration',
              'mine', NULL, 'theirs', NULL, 'effect', 'newVersion'));
            v_choices := '["update", "skip"]'::jsonb;
          END IF;
        END IF;
      END IF;

      -- What stops an item from applying here.
      IF v_action IN ('create', 'conflict') THEN
        IF v_section = 'recordTypes' THEN
          IF coalesce((v_item->>'builtIn')::boolean, false) THEN
            IF NOT EXISTS (SELECT 1 FROM api.model_kinds k WHERE k.key = v_item->>'key') THEN
              v_action := 'blocked'; v_note := 'This lab has no built-in kind called ' || (v_item->>'key') || '.';
            END IF;
          ELSE
            IF v_action = 'create' THEN
              IF EXISTS (SELECT 1 FROM api.model_kinds k WHERE k.key = v_item->>'key') THEN
                v_action := 'blocked'; v_note := (v_item->>'key') || ' is a built-in kind in this lab.';
              ELSIF EXISTS (SELECT 1 FROM api.record_models m
                             WHERE m.workspace_id = p_workspace_id AND m.identifier_prefix = upper(v_item->>'prefix')) THEN
                v_action := 'blocked'; v_note := 'The identifier prefix ' || (v_item->>'prefix') || ' is already used by another record type.';
              ELSIF v_item->>'parent' IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM api.model_kinds k WHERE k.key = v_item->>'parent')
                    AND NOT EXISTS (SELECT 1 FROM api.record_models m
                                     WHERE m.workspace_id = p_workspace_id AND m.key = v_item->>'parent')
                    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_setup->'contents'->'recordTypes') p
                                     WHERE p->>'key' = v_item->>'parent') THEN
                v_action := 'blocked'; v_note := 'The parent record type ' || (v_item->>'parent') || ' is in neither the file nor this lab.';
              END IF;
            END IF;
          END IF;
        END IF;
        IF v_section = 'recordTypes' AND v_action IN ('create', 'conflict') THEN
          SELECT f->>'termList' INTO v_layout
            FROM jsonb_array_elements(coalesce(v_item->'fields', '[]'::jsonb)) f
           WHERE f->>'termList' IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM api.term_lists tl WHERE tl.workspace_id = p_workspace_id AND tl.key = f->>'termList')
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_setup->'contents'->'termLists', '[]'::jsonb)) l
                              WHERE l->>'key' = f->>'termList')
           LIMIT 1;
          IF v_layout IS NOT NULL THEN
            v_action := 'blocked'; v_note := 'The term list ' || v_layout || ' is in neither the file nor this lab.';
          END IF;
        ELSIF v_section = 'templates' THEN
          FOR v_layout IN
            SELECT p->>'layout' FROM jsonb_array_elements(coalesce(v_item->'configuration'->'placements', '[]'::jsonb)) p
             WHERE p->>'layout' IS NOT NULL
          LOOP
            IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(internal.lab_setup_section(p_workspace_id, 'sheetLayouts')) l
                            WHERE l->>'key' = v_layout)
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_setup->'contents'->'sheetLayouts', '[]'::jsonb)) l
                                WHERE l->>'key' = v_layout) THEN
              v_action := 'blocked'; v_note := 'The sheet layout ' || v_layout || ' is in neither the file nor this lab.';
              EXIT;
            END IF;
          END LOOP;
        ELSIF v_section = 'pipelines' THEN
          v_note := 'Arrives as a draft version; publishing follows this lab''s approval rules. Web-call connections and secrets are named, never carried.';
        END IF;
      END IF;

      IF v_action IN ('blocked', 'pending') THEN
        v_choices := '["skip"]'::jsonb;
      END IF;

      v_entry := internal.lab_setup_drop_nulls(jsonb_build_object(
        'section', v_section, 'key', v_item->>'key', 'label', internal.lab_setup_label(v_item),
        'action', v_action, 'changes', v_changes, 'choices', v_choices, 'note', v_note));
      v_plan := v_plan || jsonb_build_array(v_entry);
    END LOOP;
  END LOOP;
  RETURN v_plan;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_plan(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_plan(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- The checks on the document itself, shared by preview and apply.
CREATE FUNCTION internal.lab_setup_problems(p_setup jsonb) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
BEGIN
  IF p_setup IS NULL OR jsonb_typeof(p_setup) <> 'object' THEN
    RETURN 'This is not a Sheetbase setup file.';
  END IF;
  IF p_setup->>'format' IS DISTINCT FROM 'sheetbase-setup' THEN
    RETURN 'This is not a Sheetbase setup file (format must be sheetbase-setup).';
  END IF;
  IF jsonb_typeof(p_setup->'formatVersion') IS DISTINCT FROM 'number' THEN
    RETURN 'The file has no formatVersion.';
  END IF;
  IF (p_setup->>'formatVersion')::numeric > 1 THEN
    RETURN 'The file is formatVersion ' || (p_setup->>'formatVersion') || '; this Sheetbase reads formatVersion 1. Update Sheetbase to read it.';
  END IF;
  IF jsonb_typeof(p_setup->'contents') IS DISTINCT FROM 'object' THEN
    RETURN 'The file has no contents.';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_problems(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_problems(jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Preview what importing a setup file would change. Changes nothing.
CREATE FUNCTION api.preview_lab_setup_import(p_setup jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_problem text;
  v_plan jsonb;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'schema.edit');
  v_problem := internal.lab_setup_problems(p_setup);
  IF v_problem IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'problem', v_problem, 'items', '[]'::jsonb,
      'counts', jsonb_build_object('create', 0, 'same', 0, 'conflict', 0, 'pending', 0, 'blocked', 0));
  END IF;
  v_plan := internal.lab_setup_plan(v_ws, p_setup);
  RETURN jsonb_build_object('ok', true, 'items', v_plan,
    'counts', jsonb_build_object(
      'create', (SELECT count(*) FROM jsonb_array_elements(v_plan) i WHERE i->>'action' = 'create'),
      'same', (SELECT count(*) FROM jsonb_array_elements(v_plan) i WHERE i->>'action' = 'same'),
      'conflict', (SELECT count(*) FROM jsonb_array_elements(v_plan) i WHERE i->>'action' = 'conflict'),
      'pending', (SELECT count(*) FROM jsonb_array_elements(v_plan) i WHERE i->>'action' = 'pending'),
      'blocked', (SELECT count(*) FROM jsonb_array_elements(v_plan) i WHERE i->>'action' = 'blocked')));
END $$;
--> statement-breakpoint
ALTER FUNCTION api.preview_lab_setup_import(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.preview_lab_setup_import(jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.preview_lab_setup_import(jsonb) TO authenticated, api_client;
--> statement-breakpoint

-- The fields of a record type version, as a definition. `p_fields` is the
-- file's field list; `p_start` the display order of the first one.
CREATE FUNCTION internal.lab_setup_definition_fields(p_fields jsonb, p_start integer) RETURNS jsonb
    LANGUAGE sql VOLATILE
    SET search_path TO ''
    AS $$
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', gen_random_uuid(),
      'field_name', f->>'name',
      'label', f->>'label',
      'logical_type', f->>'type',
      'nullable', NOT coalesce((f->>'required')::boolean, false),
      'description', f->'description',
      'section', f->'section',
      'unit', f->'unit',
      'quantity', f->'quantity',
      'validation', coalesce(f->'validation', '{}'::jsonb),
      'default_value', f->'default',
      'cardinality', coalesce(f->>'cardinality', 'one'),
      'show_in_list', coalesce((f->>'showInList')::boolean, false),
      'ask_on_create', coalesce((f->>'askOnCreate')::boolean, true),
      'relationship', f->'relationship',
      'category_source', CASE
        WHEN f->>'termList' IS NOT NULL THEN (
          SELECT jsonb_build_object('kind', 'vocabulary', 'vocabularyId', tl.id)
            FROM api.term_lists tl
           WHERE tl.workspace_id = api.current_workspace_id() AND tl.key = f->>'termList')
        WHEN jsonb_array_length(coalesce(f->'options', '[]'::jsonb)) > 0
          THEN '{"kind": "embedded"}'::jsonb ELSE NULL END,
      'display_order', p_start + ord::integer,
      'lifecycle', 'active',
      'source', 'By hand',
      'options', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'key', o->>'key', 'label', o->>'label',
                                            'lifecycle', 'active', 'displayOrder', oo::integer) ORDER BY oo)
          FROM jsonb_array_elements(coalesce(f->'options', '[]'::jsonb)) WITH ORDINALITY AS opt(o, oo)), '[]'::jsonb)
    ) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) WITH ORDINALITY AS fl(f, ord)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_definition_fields(jsonb, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_definition_fields(jsonb, integer) FROM PUBLIC;
--> statement-breakpoint

-- Publish a drafted record type version when the lab's approval rules allow
-- it; otherwise leave it as a draft. Returns `published` or the reason it is
-- still a draft.
CREATE FUNCTION internal.lab_setup_publish_model(p_version_id uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  PERFORM api.publish_record_model_version(p_version_id);
  RETURN 'published';
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_publish_model(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_publish_model(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Apply one record type: create it, or add to it.
CREATE FUNCTION internal.lab_setup_apply_record_type(p_workspace_id uuid, p_item jsonb, p_mode text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_key text := p_item->>'key';
  v_model api.record_models;
  v_version api.record_model_versions;
  v_published api.record_model_versions;
  v_definition jsonb;
  v_fields jsonb;
  v_field jsonb;
  v_existing jsonb;
  v_next integer;
  v_option jsonb;
  v_result text;
  v_field_row api.record_field_definitions;
  v_added integer := 0;
  v_changed integer := 0;
  v_rule jsonb;
BEGIN
  -- Built-in kinds only gain fields, switched on at once.
  IF coalesce((p_item->>'builtIn')::boolean, false) THEN
    FOR v_field IN SELECT f FROM jsonb_array_elements(p_item->'fields') f LOOP
      SELECT * INTO v_field_row FROM api.record_field_definitions d
       WHERE d.workspace_id = p_workspace_id AND d.kind = v_key AND d.field_name = v_field->>'name' AND d.lifecycle = 'active';
      IF v_field_row.id IS NULL THEN
        v_field_row := api.create_and_activate_model_field(p_workspace_id, v_key, v_field->>'name', v_field->>'label',
          v_field->>'type', NOT coalesce((v_field->>'required')::boolean, false), v_field->'default',
          coalesce(v_field->'validation', '{}'::jsonb), coalesce(v_field->'options', '[]'::jsonb),
          v_field->'unit', v_field->>'description');
        IF v_field->'quantity' IS NOT NULL OR v_field->'relationship' IS NOT NULL OR coalesce(v_field->>'cardinality', 'one') <> 'one' THEN
          PERFORM api.configure_model_field_semantics(v_field_row.id, v_field->'quantity',
            coalesce(v_field->>'cardinality', 'one'), v_field_row.category_source, v_field->'relationship');
        END IF;
        PERFORM api.update_model_field(v_field_row.id, jsonb_build_object(
          'section', v_field->'section', 'showInList', coalesce((v_field->>'showInList')::boolean, false),
          'askOnCreate', coalesce((v_field->>'askOnCreate')::boolean, true)));
        IF v_field->>'termList' IS NOT NULL THEN
          UPDATE api.record_field_definitions d
             SET category_source = (SELECT jsonb_build_object('kind', 'vocabulary', 'vocabularyId', tl.id)
                                      FROM api.term_lists tl
                                     WHERE tl.workspace_id = p_workspace_id AND tl.key = v_field->>'termList')
           WHERE d.id = v_field_row.id;
        END IF;
        v_added := v_added + 1;
      ELSIF p_mode = 'update' THEN
        PERFORM api.update_model_field(v_field_row.id, jsonb_build_object(
          'label', v_field->>'label', 'description', v_field->'description', 'section', v_field->'section',
          'showInList', coalesce((v_field->>'showInList')::boolean, false),
          'askOnCreate', coalesce((v_field->>'askOnCreate')::boolean, true)));
        v_changed := v_changed + 1;
      END IF;
    END LOOP;
    RETURN format('%s field(s) added, %s updated', v_added, v_changed);
  END IF;

  SELECT * INTO v_model FROM api.record_models m WHERE m.workspace_id = p_workspace_id AND m.key = v_key;
  IF v_model.id IS NULL THEN
    IF p_item->>'parent' IS NOT NULL THEN
      v_model := api.create_model_subtype(p_workspace_id, p_item->>'parent', v_key, p_item->>'name',
        p_item->>'prefix', p_item->>'description');
    ELSE
      v_model := api.create_workspace_model(p_workspace_id, v_key, p_item->>'name', p_item->>'prefix',
        p_item->>'description');
    END IF;
    v_fields := internal.lab_setup_definition_fields(p_item->'fields', 0);
    v_version := api.create_record_model_version(v_model.id, 'Imported from a setup file');
    v_version := api.replace_record_model_version_definition(v_version.id, v_version.revision,
      jsonb_build_object('fields', v_fields), 'Imported from a setup file');
    v_result := internal.lab_setup_publish_model(v_version.id);
  ELSE
    SELECT * INTO v_published FROM api.record_model_versions mv
     WHERE mv.model_id = v_model.id AND mv.lifecycle = 'published' ORDER BY mv.version DESC LIMIT 1;
    v_fields := coalesce(v_published.definition->'fields', '[]'::jsonb);
    v_next := coalesce((SELECT max((f->>'display_order')::integer) FROM jsonb_array_elements(v_fields) f), 0);

    -- Fields the file has and the lab lacks are added; with `update`, labels,
    -- descriptions and placement of fields the lab has are taken from the file.
    FOR v_field IN SELECT f FROM jsonb_array_elements(p_item->'fields') f LOOP
      SELECT f2 INTO v_existing FROM jsonb_array_elements(v_fields) f2
       WHERE f2->>'field_name' = v_field->>'name' AND coalesce(f2->>'lifecycle', 'active') = 'active';
      IF v_existing IS NULL THEN
        v_next := v_next + 1;
        v_fields := v_fields || internal.lab_setup_definition_fields(jsonb_build_array(v_field), v_next - 1);
        v_added := v_added + 1;
      ELSE
        v_fields := (
          SELECT jsonb_agg(
            CASE WHEN f2->>'field_name' = v_field->>'name' AND coalesce(f2->>'lifecycle', 'active') = 'active' THEN
              f2
              || CASE WHEN p_mode = 'update' THEN jsonb_build_object('label', v_field->>'label',
                   'description', v_field->'description', 'section', v_field->'section',
                   'show_in_list', coalesce((v_field->>'showInList')::boolean, false),
                   'ask_on_create', coalesce((v_field->>'askOnCreate')::boolean, true)) ELSE '{}'::jsonb END
              || jsonb_build_object('options', (f2->'options') || coalesce((
                   SELECT jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'key', o->>'key', 'label', o->>'label',
                            'lifecycle', 'active',
                            'displayOrder', coalesce((SELECT max((eo->>'displayOrder')::integer) FROM jsonb_array_elements(f2->'options') eo), 0) + oo::integer))
                     FROM jsonb_array_elements(coalesce(v_field->'options', '[]'::jsonb)) WITH ORDINALITY AS opt(o, oo)
                    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(f2->'options') eo WHERE eo->>'key' = o->>'key')), '[]'::jsonb))
            ELSE f2 END ORDER BY coalesce((f2->>'display_order')::integer, 0))
            FROM jsonb_array_elements(v_fields) f2);
        IF p_mode = 'update' THEN v_changed := v_changed + 1; END IF;
      END IF;
    END LOOP;

    IF v_added > 0 OR v_changed > 0 THEN
      v_version := api.create_record_model_version(v_model.id, 'Imported from a setup file');
      v_version := api.replace_record_model_version_definition(v_version.id, v_version.revision,
        jsonb_build_object('fields', v_fields), 'Imported from a setup file');
      v_result := internal.lab_setup_publish_model(v_version.id);
    END IF;
  END IF;

  -- Registry settings, rules and link rules the lab does not have yet.
  IF NOT coalesce(v_model.is_registry, false) AND p_item->'registry' IS NOT NULL
     AND coalesce(v_result, 'published') = 'published' THEN
    PERFORM api.set_model_registry(v_key, true,
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_item->'registry'->'keyFields', '[]'::jsonb))),
      p_item->'registry'->>'sequenceField');
    IF p_item->'registry'->>'lotKind' IS NOT NULL THEN
      PERFORM api.set_registry_lot_kind(v_key, p_item->'registry'->>'lotKind');
    END IF;
  END IF;
  IF coalesce(v_result, 'published') = 'published' THEN
    FOR v_rule IN SELECT r FROM jsonb_array_elements(coalesce(p_item->'rules', '[]'::jsonb)) r LOOP
      IF NOT EXISTS (SELECT 1 FROM api.model_rules mr WHERE mr.workspace_id = p_workspace_id
                      AND mr.model_key = v_key AND mr.name = v_rule->>'name') THEN
        PERFORM api.create_model_rule(p_workspace_id, v_key, v_rule->>'name',
          ARRAY(SELECT jsonb_array_elements_text(v_rule->'fields')), v_rule->'condition',
          v_rule->>'effect', v_rule->>'message');
      END IF;
    END LOOP;
  END IF;

  RETURN CASE
    WHEN v_result IS NOT NULL AND v_result <> 'published' THEN 'saved as a draft version (' || v_result
      || '); submit it for approval from Record types, then import again to add its rules and registry settings'
    ELSE format('%s field(s) added, %s updated', v_added, v_changed) END;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_apply_record_type(uuid, jsonb, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_apply_record_type(uuid, jsonb, text) FROM PUBLIC;
--> statement-breakpoint

-- Link rules wait until every record type of the import exists.
CREATE FUNCTION internal.lab_setup_apply_links(p_workspace_id uuid, p_item jsonb) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_link jsonb;
  v_count integer := 0;
BEGIN
  FOR v_link IN SELECT l FROM jsonb_array_elements(coalesce(p_item->'links', '[]'::jsonb)) l LOOP
    IF NOT EXISTS (SELECT 1 FROM api.model_relationship_rules r WHERE r.workspace_id = p_workspace_id
                    AND r.source_model_key = p_item->>'key' AND r.link_type = v_link->>'type'
                    AND r.target_model_key = v_link->>'target') THEN
      PERFORM api.configure_model_relationship_rule(p_workspace_id, p_item->>'key', v_link->>'type',
        v_link->>'target', coalesce((v_link->>'min')::integer, 0), (v_link->>'max')::integer, v_link->>'label');
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_apply_links(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_apply_links(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Turn the file's template configuration into one this lab stores: a sheet
-- placement names its layout by key; here it points at the layout's newest
-- published version.
CREATE FUNCTION internal.lab_setup_resolve_template(p_workspace_id uuid, p_configuration jsonb) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_placement jsonb;
  v_placements jsonb := '[]'::jsonb;
  v_version uuid;
BEGIN
  IF jsonb_typeof(p_configuration->'placements') <> 'array' THEN
    RETURN p_configuration;
  END IF;
  FOR v_placement IN SELECT p FROM jsonb_array_elements(p_configuration->'placements') WITH ORDINALITY AS pl(p, ord) ORDER BY ord LOOP
    IF v_placement->>'layout' IS NOT NULL THEN
      SELECT sv.id INTO v_version FROM api.sheet_definition_versions sv
        JOIN api.sheet_definitions sd ON sd.id = sv.definition_id
       WHERE sd.workspace_id = p_workspace_id AND sd.key = v_placement->>'layout' AND sv.lifecycle = 'published'
       ORDER BY sv.version DESC LIMIT 1;
      IF v_version IS NULL THEN
        RAISE EXCEPTION 'the sheet layout % has no published version in this lab', v_placement->>'layout' USING ERRCODE = 'SB071';
      END IF;
      v_placement := (v_placement - 'layout') || jsonb_build_object('definitionVersionId', v_version);
    END IF;
    v_placements := v_placements || jsonb_build_array(v_placement);
  END LOOP;
  RETURN jsonb_set(p_configuration, '{placements}', v_placements);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_resolve_template(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_resolve_template(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- Apply one item of a section. Returns what happened, in words.
CREATE FUNCTION internal.lab_setup_apply_item(p_workspace_id uuid, p_section text, p_item jsonb, p_action text, p_mode text) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_key text := p_item->>'key';
  v_definition jsonb;
  v_version_row jsonb;
  v_sd api.sheet_definitions;
  v_sv api.sheet_definition_versions;
  v_nt api.notebook_templates;
  v_nv api.notebook_template_versions;
  v_pd api.pipeline_definitions;
  v_pv api.pipeline_definition_versions;
  v_config jsonb;
  v_workflow jsonb;
  v_result text;
  v_list api.term_lists;
  v_term jsonb;
  v_added integer := 0;
BEGIN
  IF p_section = 'termLists' THEN
    IF p_action = 'create' THEN
      v_list := api.create_term_list(v_key, p_item->>'label', p_item->>'description');
    ELSE
      SELECT * INTO v_list FROM api.term_lists l WHERE l.workspace_id = p_workspace_id AND l.key = v_key;
    END IF;
    FOR v_term IN SELECT t FROM jsonb_array_elements(coalesce(p_item->'terms', '[]'::jsonb)) t LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM api.term_list_terms x WHERE x.term_list_id = v_list.id AND x.key = v_term->>'key');
      PERFORM api.add_term(v_list.id, v_term->>'key', v_term->>'label', v_term->>'description',
        v_term->'ontology'->>'source', v_term->'ontology'->>'id', v_term->'ontology'->>'uri', v_term->'ontology'->>'label');
      v_added := v_added + 1;
    END LOOP;
    RETURN CASE WHEN p_action = 'create' THEN 'created' ELSE v_added || ' term(s) added' END;

  ELSIF p_section = 'sheetLayouts' THEN
    IF p_action = 'create' THEN
      v_definition := api.create_sheet_definition(p_workspace_id, v_key, p_item->>'name', p_item->>'description', p_item->'configuration');
      v_sv := jsonb_populate_record(NULL::api.sheet_definition_versions, v_definition->'version');
    ELSE
      SELECT * INTO v_sd FROM api.sheet_definitions d WHERE d.workspace_id = p_workspace_id AND d.key = v_key;
      v_sv := api.create_sheet_definition_version(v_sd.id, v_sd.revision, p_item->'configuration');
    END IF;
    PERFORM api.publish_sheet_definition_version(v_sv.id, v_sv.revision);
    RETURN CASE WHEN p_action = 'create' THEN 'created' ELSE 'new version published' END;

  ELSIF p_section = 'recordTypes' THEN
    v_result := internal.lab_setup_apply_record_type(p_workspace_id, p_item, p_mode);
    RETURN CASE WHEN p_action = 'create' THEN 'created; ' || v_result ELSE v_result END;

  ELSIF p_section = 'workflows' THEN
    v_workflow := jsonb_build_object(
      'statuses', (SELECT jsonb_agg(jsonb_build_object('key', s->>'key', 'label', s->>'label', 'category', s->>'category',
                      'isInitial', coalesce((s->>'initial')::boolean, false), 'setBy', s->'setBy'))
                     FROM jsonb_array_elements(p_item->'statuses') s),
      'needsReview', coalesce((p_item->>'needsReview')::boolean, false),
      'needsSignature', coalesce((p_item->>'needsSignature')::boolean, false),
      'reasonWhenBackwards', coalesce((p_item->>'reasonWhenBackwards')::boolean, true),
      'requiredFields', coalesce(p_item->'requiredFields', '[]'::jsonb),
      'movedBy', coalesce(p_item->>'movedBy', 'editors'));
    PERFORM api.save_record_workflow(CASE WHEN v_key = '_default' THEN NULL ELSE v_key END, v_workflow,
      NULL, NULL, 'Imported from a setup file');
    RETURN CASE WHEN p_action = 'create' THEN 'created' ELSE 'replaced' END;

  ELSIF p_section = 'templates' THEN
    v_config := internal.lab_setup_resolve_template(p_workspace_id, p_item->'configuration');
    IF p_action = 'create' THEN
      v_definition := api.create_notebook_template(p_workspace_id, v_key, p_item->>'name', p_item->>'description', v_config);
      v_nv := jsonb_populate_record(NULL::api.notebook_template_versions, v_definition->'version');
    ELSE
      SELECT * INTO v_nt FROM api.notebook_templates t WHERE t.workspace_id = p_workspace_id AND t.key = v_key;
      v_nv := api.create_notebook_template_version(v_nt.id, v_nt.revision, v_config);
    END IF;
    PERFORM api.publish_notebook_template_version(v_nv.id, v_nv.revision, 'Imported from a setup file');
    RETURN CASE WHEN p_action = 'create' THEN 'created' ELSE 'new version published' END;

  ELSIF p_section = 'pipelines' THEN
    IF p_action = 'create' THEN
      v_pd := api.create_pipeline_definition(p_workspace_id, v_key, p_item->>'name', p_item->>'description');
    ELSE
      SELECT * INTO v_pd FROM api.pipeline_definitions d WHERE d.workspace_id = p_workspace_id AND d.key = v_key;
    END IF;
    PERFORM api.create_pipeline_definition_version(p_workspace_id, v_pd.id, p_item->'configuration');
    RETURN 'draft version added; publish it from the pipeline';
  END IF;
  RAISE EXCEPTION 'unknown setup section %', p_section USING ERRCODE = 'SB071';
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_apply_item(uuid, text, jsonb, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_apply_item(uuid, text, jsonb, text, text) FROM PUBLIC;
--> statement-breakpoint

-- Import a setup file. `p_decisions` maps "<section>/<key>" to what to do with
-- that item: `create` or `skip` for an item the lab lacks; `skip`, `add` or
-- `update` for a record type that differs; `skip` or `update` for anything
-- else that differs. Without a decision a new item is created and a
-- differing one is left alone. Nothing is deleted. Each item stands alone:
-- one that fails is reported and does not stop the others.
CREATE FUNCTION api.apply_lab_setup_import(p_setup jsonb, p_decisions jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_problem text;
  v_plan jsonb;
  v_entry jsonb;
  v_item jsonb;
  v_decision text;
  v_status text;
  v_message text;
  v_results jsonb := '[]'::jsonb;
  v_section text;
  v_counts jsonb;
  v_links integer;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'schema.edit');
  v_problem := internal.lab_setup_problems(p_setup);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION '%', v_problem USING ERRCODE = 'SB071';
  END IF;
  IF jsonb_typeof(coalesce(p_decisions, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'decisions must be an object of "<section>/<key>" to a choice' USING ERRCODE = 'SB071';
  END IF;

  v_plan := internal.lab_setup_plan(v_ws, p_setup);

  -- Sections in dependency order.
  FOREACH v_section IN ARRAY ARRAY['termLists', 'sheetLayouts', 'recordTypes', 'workflows', 'templates', 'pipelines'] LOOP
    FOR v_entry IN SELECT e FROM jsonb_array_elements(v_plan) e WHERE e->>'section' = v_section LOOP
      SELECT i INTO v_item FROM jsonb_array_elements(p_setup->'contents'->v_section) i WHERE i->>'key' = v_entry->>'key';
      v_decision := coalesce(p_decisions->>(v_section || '/' || (v_entry->>'key')),
        CASE WHEN v_entry->>'action' = 'create' THEN 'create' ELSE 'skip' END);
      v_status := NULL;
      v_message := NULL;

      IF v_entry->>'action' = 'same' THEN
        v_status := 'same';
      ELSIF v_entry->>'action' IN ('blocked', 'pending') THEN
        v_status := v_entry->>'action'; v_message := v_entry->>'note';
      ELSIF v_decision = 'skip' THEN
        v_status := 'skipped';
      ELSIF NOT (v_entry->'choices' ? v_decision) THEN
        v_status := 'failed'; v_message := format('"%s" is not a choice for this item (%s).', v_decision, v_entry->'choices');
      ELSE
        BEGIN
          v_message := internal.lab_setup_apply_item(v_ws, v_section, v_item, v_entry->>'action', v_decision);
          v_status := CASE WHEN v_entry->>'action' = 'create' THEN 'created' ELSE 'updated' END;
        EXCEPTION WHEN OTHERS THEN
          v_status := 'failed'; v_message := SQLERRM;
        END;
      END IF;
      v_results := v_results || jsonb_build_array(internal.lab_setup_drop_nulls(jsonb_build_object(
        'section', v_section, 'key', v_entry->>'key', 'label', v_entry->>'label',
        'status', v_status, 'message', v_message)));
    END LOOP;

    -- Link rules, once every record type of the file exists.
    IF v_section = 'recordTypes' THEN
      FOR v_item IN SELECT i FROM jsonb_array_elements(coalesce(p_setup->'contents'->'recordTypes', '[]'::jsonb)) i
                     WHERE i->'links' IS NOT NULL LOOP
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_results) r
                    WHERE r->>'section' = 'recordTypes' AND r->>'key' = v_item->>'key' AND r->>'status' IN ('created', 'updated')) THEN
          BEGIN
            v_links := internal.lab_setup_apply_links(v_ws, v_item);
          EXCEPTION WHEN OTHERS THEN
            v_results := v_results || jsonb_build_array(jsonb_build_object(
              'section', 'recordTypes', 'key', v_item->>'key', 'label', internal.lab_setup_label(v_item),
              'status', 'failed', 'message', 'link rules: ' || SQLERRM));
          END;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  v_counts := jsonb_build_object(
    'created', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'created'),
    'updated', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'updated'),
    'same', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'same'),
    'skipped', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'skipped'),
    'pending', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'pending'),
    'blocked', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'blocked'),
    'failed', (SELECT count(*) FROM jsonb_array_elements(v_results) r WHERE r->>'status' = 'failed'));

  IF (v_counts->>'created')::integer + (v_counts->>'updated')::integer > 0 THEN
    PERFORM internal.emit_change_event(v_ws, 'lab_setup', gen_random_uuid(), 'create', NULL, NULL,
      jsonb_build_object('effect', 'imported', 'counts', v_counts,
        'source', p_setup->'source'->>'name', 'formatVersion', (p_setup->>'formatVersion')::integer));
  END IF;

  RETURN jsonb_build_object('counts', v_counts, 'items', v_results);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.apply_lab_setup_import(jsonb, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.apply_lab_setup_import(jsonb, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.apply_lab_setup_import(jsonb, jsonb) TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES ('lab_setup.imported')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES ('lab_setup.imported')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- Pipeline actions for the setup file operations.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('export_lab_setup', '{"operation":"export_lab_setup","rpc":"export_lab_setup","label":"Export the lab setup","description":"Returns what the lab built on top of Sheetbase as one setup document: shared term lists, sheet layouts, record types with their fields, rules and link rules, record workflows, notebook templates and pipelines. It never includes lab data, people, secrets or connections. Save it as JSON to import into another workspace or install, or to keep a copy of the setup. The document is `{ \"format\": \"sheetbase-setup\", \"formatVersion\": 1, \"contents\": { \"termLists\", \"sheetLayouts\", \"recordTypes\", \"workflows\", \"templates\", \"pipelines\" } }`. Every item is named by its `key`, never a database id. See the setup file format page for the shape of each item. Needs the right to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_sections","type":"text[]","required":false,"nullable":true}]}'::jsonb);
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('preview_lab_setup_import', '{"operation":"preview_lab_setup_import","rpc":"preview_lab_setup_import","label":"Preview a setup import","description":"Compares a setup document with this workspace and says, for each item, what an import would do: `create` (not here yet), `same` (already identical), `conflict` (here but different; `changes` lists how, each with the `effect` of taking the file: `add`, `update`, `replace`, `newVersion` or `keep`), `pending` (here as a draft waiting to be published) or `blocked` (`note` says why). `choices` lists what may be decided for the item. Returns `{ ok, problem, items, counts }`. The document is `{ \"format\": \"sheetbase-setup\", \"formatVersion\": 1, \"contents\": { \"termLists\", \"sheetLayouts\", \"recordTypes\", \"workflows\", \"templates\", \"pipelines\" } }`. Every item is named by its `key`, never a database id. See the setup file format page for the shape of each item. Needs the right to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_setup","type":"jsonb","required":true,"nullable":false}]}'::jsonb);
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_lab_setup_import', '{"operation":"apply_lab_setup_import","rpc":"apply_lab_setup_import","label":"Import a lab setup","description":"Imports a setup document. Items the lab lacks are created; items that differ are left alone unless `p_decisions` chooses otherwise. Nothing is deleted, a field never changes type, and each item stands alone: one that fails is reported and does not stop the others. A record type is saved as a draft version when the lab needs its publication approved, and the result says so. Preview first with `preview_lab_setup_import`. `p_decisions` maps `\"<section>/<key>\"` to `create`, `add`, `update` or `skip` (the `choices` the preview gave). Returns `{ counts, items }` with each item''s `status` (`created`, `updated`, `same`, `skipped`, `pending`, `blocked` or `failed`) and `message`. The document is `{ \"format\": \"sheetbase-setup\", \"formatVersion\": 1, \"contents\": { \"termLists\", \"sheetLayouts\", \"recordTypes\", \"workflows\", \"templates\", \"pipelines\" } }`. Every item is named by its `key`, never a database id. See the setup file format page for the shape of each item. Needs the right to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Sends `lab_setup.imported`.","arguments":[{"name":"p_setup","type":"jsonb","required":true,"nullable":false},{"name":"p_decisions","type":"jsonb","required":false,"nullable":true}]}'::jsonb);
