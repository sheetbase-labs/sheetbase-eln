-- Python pipelines travel in a setup file too.
--
-- The file carries the code (each python step's `statement`) and the
-- requirements. The pipeline arrives as a draft whose runner pin is a
-- placeholder: nothing runs from it. The runner is pinned when an admin opens
-- the pipeline in the editor and saves it, and the placeholder cannot be sent
-- for approval, published or run.

CREATE FUNCTION internal.lab_setup_pending_runtime() RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ SELECT 'sheetbase-pending/runtime@sha256:' || repeat('0', 64) $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_pending_runtime() OWNER TO migrator;
--> statement-breakpoint

-- The Python of a pipeline, for the preview.
CREATE FUNCTION internal.lab_setup_pipeline_code(p_config jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT nullif(coalesce(jsonb_agg(jsonb_build_object('step', st->>'name', 'language', 'python', 'source', st->>'statement')
                                   ORDER BY ord), '[]'::jsonb), '[]'::jsonb)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_config->'steps') = 'array' THEN p_config->'steps' ELSE '[]'::jsonb END)
         WITH ORDINALITY AS e(st, ord)
    JOIN internal.pipeline_step_kinds k ON k.kind = e.st->>'kind' AND k.runs = 'python'
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_pipeline_code(jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_setup_pipeline_code(jsonb) FROM PUBLIC;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION internal.lab_setup_pipeline_words(p_needs jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN jsonb_array_length(p_needs->'ask') > 0
           THEN ' Step(s) ' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(p_needs->'ask') x)
                || ' ask the person importing until you choose who to ask.' ELSE '' END
      || CASE WHEN jsonb_array_length(p_needs->'notify') > 0
           THEN ' Webhook step(s) ' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(p_needs->'notify') x)
                || ' are left out: choose a destination and add them again.' ELSE '' END
      || CASE WHEN coalesce((p_needs->>'python')::boolean, false)
           THEN ' Contains Python code: read it before you go on. Nothing runs until an admin opens the pipeline, which pins the Python runner, and publishes it.' ELSE '' END
$$;
--> statement-breakpoint

-- Ask steps ask the importing person, webhook steps are left out, and a
-- Python pipeline gets the placeholder runner pin.
CREATE OR REPLACE FUNCTION internal.lab_setup_pipeline_fill(p_config jsonb) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT CASE WHEN jsonb_typeof(p_config->'steps') <> 'array' THEN p_config ELSE
    CASE WHEN coalesce((internal.lab_setup_pipeline_needs(p_config)->>'python')::boolean, false)
         THEN jsonb_set(filled.c, '{pythonRuntime}', to_jsonb(internal.lab_setup_pending_runtime()))
         ELSE filled.c END
  END
  FROM (SELECT jsonb_set(p_config, '{steps}', coalesce((
      SELECT jsonb_agg(CASE WHEN k.runs = 'ask' AND coalesce(jsonb_array_length(e.st->'ask'->'askedUserIds'), 0) = 0
                         THEN jsonb_set(e.st, '{ask,askedUserIds}', jsonb_build_array(api.current_user_id()))
                         ELSE e.st END ORDER BY e.ord)
        FROM jsonb_array_elements(p_config->'steps') WITH ORDINALITY AS e(st, ord)
        LEFT JOIN internal.pipeline_step_kinds k ON k.kind = e.st->>'kind'
       WHERE coalesce(k.runs, '') <> 'notify'), '[]'::jsonb)) AS c) filled
$$;
--> statement-breakpoint

-- A version with the placeholder pin cannot be sent for approval or published:
-- an admin opens the pipeline and saves it first, which pins the real runner.
CREATE FUNCTION internal.lab_setup_guard_pending_runtime() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_config jsonb;
BEGIN
  IF TG_TABLE_NAME = 'approval_requests' THEN
    IF NEW.object_kind <> 'pipeline_definition_version' THEN RETURN NEW; END IF;
    SELECT configuration INTO v_config FROM api.pipeline_definition_versions WHERE id = NEW.object_id;
  ELSE
    IF NEW.lifecycle <> 'published' OR OLD.lifecycle = 'published' THEN RETURN NEW; END IF;
    v_config := NEW.configuration;
  END IF;
  IF v_config->>'pythonRuntime' = internal.lab_setup_pending_runtime() THEN
    RAISE EXCEPTION 'This pipeline came from a setup file and has no Python runner yet. Open it and save it to pin the runner, then publish.'
      USING ERRCODE = 'SB070';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_setup_guard_pending_runtime() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER lab_setup_pending_runtime_publish BEFORE UPDATE OF lifecycle ON api.pipeline_definition_versions
    FOR EACH ROW EXECUTE FUNCTION internal.lab_setup_guard_pending_runtime();
--> statement-breakpoint
CREATE TRIGGER lab_setup_pending_runtime_approval BEFORE INSERT ON api.approval_requests
    FOR EACH ROW EXECUTE FUNCTION internal.lab_setup_guard_pending_runtime();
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
          v_note := 'Arrives as a draft version; publishing follows this lab''s approval rules. Web-call connections and secrets are named, never carried.'
            || internal.lab_setup_pipeline_words(v_needs);
        END IF;
      END IF;

      IF v_action IN ('blocked', 'pending') THEN
        v_choices := '["skip"]'::jsonb;
      END IF;

      v_entry := internal.lab_setup_drop_nulls(jsonb_build_object(
        'section', v_section, 'key', v_item->>'key', 'label', internal.lab_setup_label(v_item),
        'action', v_action, 'changes', v_changes, 'choices', v_choices, 'note', v_note,
        'code', CASE WHEN v_section = 'pipelines' AND v_action IN ('create', 'conflict')
                     THEN internal.lab_setup_pipeline_code(v_item->'configuration') END));
      v_plan := v_plan || jsonb_build_array(v_entry);
    END LOOP;
  END LOOP;
  RETURN v_plan;
END $$;
--> statement-breakpoint
