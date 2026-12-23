-- One import is enough, and imported drafts can be sent for approval together.
--
-- A record type waiting for approval keeps its registry settings and rules
-- with it (internal.lab_setup_held) and they apply the moment the version is
-- published. Pipelines that need something this install cannot carry (people
-- to ask, webhook destinations) arrive as drafts with that part left to fill in.

CREATE TABLE internal.lab_setup_held (
    version_id uuid PRIMARY KEY REFERENCES api.record_model_versions(id) ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    model_key text NOT NULL,
    item jsonb NOT NULL,
    problem text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE internal.lab_setup_held OWNER TO migrator;
--> statement-breakpoint

-- Registry settings and rules of a record type, the ones the lab lacks.
CREATE FUNCTION internal.lab_setup_apply_settings(p_workspace_id uuid, p_item jsonb) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_key text := p_item->>'key';
  v_model api.record_models;
  v_rule jsonb;
BEGIN
  SELECT * INTO v_model FROM api.record_models m WHERE m.workspace_id = p_workspace_id AND m.key = v_key;
  IF NOT coalesce(v_model.is_registry, false) AND p_item->'registry' IS NOT NULL THEN
    PERFORM api.set_model_registry(v_key, true,
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_item->'registry'->'keyFields', '[]'::jsonb))),
      p_item->'registry'->>'sequenceField');
    IF p_item->'registry'->>'lotKind' IS NOT NULL THEN
      PERFORM api.set_registry_lot_kind(v_key, p_item->'registry'->>'lotKind');
    END IF;
  END IF;
  FOR v_rule IN SELECT r FROM jsonb_array_elements(coalesce(p_item->'rules', '[]'::jsonb)) r LOOP
    IF NOT EXISTS (SELECT 1 FROM api.model_rules mr WHERE mr.workspace_id = p_workspace_id
                    AND mr.model_key = v_key AND mr.name = v_rule->>'name') THEN
      PERFORM api.create_model_rule(p_workspace_id, v_key, v_rule->>'name',
        ARRAY(SELECT jsonb_array_elements_text(v_rule->'fields')), v_rule->'condition',
        v_rule->>'effect', v_rule->>'message');
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_apply_settings(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_apply_settings(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint

-- When a held version is published, apply what was held. A failure never
-- blocks the publication: it is kept on the held row.
CREATE FUNCTION internal.lab_setup_after_publish() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_held internal.lab_setup_held;
BEGIN
  SELECT * INTO v_held FROM internal.lab_setup_held h WHERE h.version_id = NEW.id;
  IF v_held.version_id IS NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM internal.lab_setup_apply_settings(v_held.workspace_id, v_held.item);
    DELETE FROM internal.lab_setup_held WHERE version_id = NEW.id;
  EXCEPTION WHEN OTHERS THEN
    UPDATE internal.lab_setup_held SET problem = SQLERRM WHERE version_id = NEW.id;
  END;
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_after_publish() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_after_publish() FROM PUBLIC;
--> statement-breakpoint
-- Deferred to the end of the transaction, once the publication has projected
-- the version's fields.
CREATE CONSTRAINT TRIGGER lab_setup_after_publish AFTER UPDATE OF lifecycle ON api.record_model_versions
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.lifecycle = 'published' AND OLD.lifecycle IS DISTINCT FROM 'published')
    EXECUTE FUNCTION internal.lab_setup_after_publish();
--> statement-breakpoint

-- What a pipeline from a file needs that this lab must supply.
CREATE FUNCTION internal.lab_setup_pipeline_needs(p_config jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  WITH s AS (
    SELECT st->>'name' AS name, k.runs
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_config->'steps') = 'array' THEN p_config->'steps' ELSE '[]'::jsonb END) st
      JOIN internal.pipeline_step_kinds k ON k.kind = st->>'kind'
  )
  SELECT jsonb_build_object(
    'python', EXISTS (SELECT 1 FROM s WHERE runs = 'python'),
    'ask', coalesce((SELECT jsonb_agg(name) FROM s WHERE runs = 'ask'), '[]'::jsonb),
    'notify', coalesce((SELECT jsonb_agg(name) FROM s WHERE runs = 'notify'), '[]'::jsonb))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_pipeline_needs(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_pipeline_needs(jsonb) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION internal.lab_setup_pipeline_words(p_needs jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN jsonb_array_length(p_needs->'ask') > 0
           THEN ' Step(s) ' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(p_needs->'ask') x)
                || ' ask the person importing until you choose who to ask.' ELSE '' END
      || CASE WHEN jsonb_array_length(p_needs->'notify') > 0
           THEN ' Webhook step(s) ' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(p_needs->'notify') x)
                || ' are left out: choose a destination and add them again.' ELSE '' END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_pipeline_words(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_pipeline_words(jsonb) FROM PUBLIC;
--> statement-breakpoint

-- The configuration as this lab can hold it: ask steps ask the importing
-- person, webhook steps (destinations belong to a lab) are left out.
CREATE FUNCTION internal.lab_setup_pipeline_fill(p_config jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN jsonb_typeof(p_config->'steps') <> 'array' THEN p_config ELSE
    jsonb_set(p_config, '{steps}', coalesce((
      SELECT jsonb_agg(CASE WHEN k.runs = 'ask' AND coalesce(jsonb_array_length(e.st->'ask'->'askedUserIds'), 0) = 0
                         THEN jsonb_set(e.st, '{ask,askedUserIds}', jsonb_build_array(api.current_user_id()))
                         ELSE e.st END ORDER BY e.ord)
        FROM jsonb_array_elements(p_config->'steps') WITH ORDINALITY AS e(st, ord)
        LEFT JOIN internal.pipeline_step_kinds k ON k.kind = e.st->>'kind'
       WHERE coalesce(k.runs, '') <> 'notify'), '[]'::jsonb)) END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_pipeline_fill(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_pipeline_fill(jsonb) FROM PUBLIC;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION internal.lab_setup_definition_fields(p_fields jsonb, p_start integer) RETURNS jsonb
    LANGUAGE sql VOLATILE
    SET search_path TO ''
    AS $$
  SELECT coalesce(jsonb_agg(
    internal.lab_setup_drop_nulls(jsonb_build_object(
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
    )) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(coalesce(p_fields, '[]'::jsonb)) WITH ORDINALITY AS fl(f, ord)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.lab_setup_apply_record_type(p_workspace_id uuid, p_item jsonb, p_mode text) RETURNS text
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

  -- Registry settings and rules need the published fields. When the version
  -- waits for approval they are held with it and applied the moment it is
  -- published (see lab_setup_after_publish).
  IF coalesce(v_result, 'published') = 'published' THEN
    PERFORM internal.lab_setup_apply_settings(p_workspace_id, p_item);
  ELSE
    INSERT INTO internal.lab_setup_held (version_id, workspace_id, model_key, item)
    VALUES (v_version.id, p_workspace_id, v_key, p_item)
    ON CONFLICT (version_id) DO UPDATE SET item = EXCLUDED.item, problem = NULL;
  END IF;

  RETURN CASE
    WHEN v_result IS NOT NULL AND v_result <> 'published' THEN 'saved as a draft version (' || v_result
      || '); its rules and registry settings are held and apply when it is approved and published'
    ELSE format('%s field(s) added, %s updated', v_added, v_changed) END;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.lab_setup_plan(p_workspace_id uuid, p_setup jsonb) RETURNS jsonb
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
  v_needs jsonb;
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
          v_needs := internal.lab_setup_pipeline_needs(v_item->'configuration');
          IF coalesce((v_needs->>'python')::boolean, false) THEN
            v_action := 'blocked';
            v_note := 'Runs Python, which needs the Python runner pinned for this install. It can only be added from the pipeline editor.';
          ELSE
            v_note := 'Arrives as a draft version; publishing follows this lab''s approval rules. Web-call connections and secrets are named, never carried.'
              || internal.lab_setup_pipeline_words(v_needs);
          END IF;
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
CREATE OR REPLACE FUNCTION internal.lab_setup_apply_item(p_workspace_id uuid, p_section text, p_item jsonb, p_action text, p_mode text) RETURNS text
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
    PERFORM api.create_pipeline_definition_version(p_workspace_id, v_pd.id,
      internal.lab_setup_pipeline_fill(p_item->'configuration'));
    RETURN 'draft version added; publish it from the pipeline'
      || internal.lab_setup_pipeline_words(internal.lab_setup_pipeline_needs(p_item->'configuration'));
  END IF;
  RAISE EXCEPTION 'unknown setup section %', p_section USING ERRCODE = 'SB071';
END $$;
--> statement-breakpoint

-- Send every record type draft an import left waiting for approval, in one go.
-- The approval step itself stays: other people decide, then publish.
CREATE FUNCTION api.submit_lab_setup_drafts(p_reason text DEFAULT NULL) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_held record;
  v_items jsonb := '[]'::jsonb;
  v_status text;
  v_message text;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'schema.edit');
  FOR v_held IN
    SELECT h.model_key, h.version_id, v.revision
      FROM internal.lab_setup_held h
      JOIN api.record_model_versions v ON v.id = h.version_id
     WHERE h.workspace_id = v_ws AND v.lifecycle = 'draft'
     ORDER BY h.model_key
  LOOP
    v_status := 'submitted'; v_message := NULL;
    IF internal.approval_publish_blocker('record_model_version', v_held.version_id) = 'approval pending' THEN
      v_status := 'already waiting';
    ELSE
      BEGIN
        PERFORM api.submit_approval_request(v_ws, 'record_model_version', v_held.version_id,
          ARRAY['owner', 'reviewer'], coalesce(nullif(btrim(p_reason), ''), 'Imported from a setup file'),
          true, 2, v_held.revision);
      EXCEPTION WHEN OTHERS THEN
        v_status := 'failed'; v_message := SQLERRM;
      END;
    END IF;
    v_items := v_items || jsonb_build_array(internal.lab_setup_drop_nulls(jsonb_build_object(
      'key', v_held.model_key, 'status', v_status, 'message', v_message)));
  END LOOP;
  RETURN jsonb_build_object(
    'submitted', (SELECT count(*) FROM jsonb_array_elements(v_items) i WHERE i->>'status' = 'submitted'),
    'items', v_items);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.submit_lab_setup_drafts(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.submit_lab_setup_drafts(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.submit_lab_setup_drafts(text) TO authenticated, api_client;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('submit_lab_setup_drafts', '{"operation":"submit_lab_setup_drafts","rpc":"submit_lab_setup_drafts","label":"Send imported drafts for approval","description":"A record type from a setup file arrives as a draft version, because publishing one always needs approval. This asks the owners and reviewers to approve every such draft in one go (the person who asks cannot approve; owners and reviewers both must). Deciding and publishing stay with them in the app. When a version is published, the registry settings and rules that came with it apply at once. Returns `{ submitted, items }` with each record type''s `status` (`submitted`, `already waiting` or `failed`). Needs the right to edit record types and sheets (owners and admins). A token acts as the person it belongs to.","arguments":[{"name":"p_reason","type":"text","required":false,"nullable":true}]}'::jsonb);
