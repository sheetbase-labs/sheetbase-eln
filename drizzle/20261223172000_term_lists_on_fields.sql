-- Fields use shared term lists, and a field's own choices move to a list.
--
-- A record field that takes its choices from a shared list
-- (`category_source = {kind:'vocabulary', vocabularyId}`) keeps a copy of the
-- list's terms in `model_field_options`, so every check, picker and report that
-- already reads a field's options keeps working with no change. The copy is kept
-- by the database, never by hand:
--
-- 1. Adding, renaming, ordering, retiring or restoring a term updates that
--    copy on every field that uses the list.
-- 2. A field that starts to use a list gets the list's terms. A choice it had
--    that is not in the list is retired, not deleted, so values already
--    stored stay valid.
-- 3. `create_term_list_from_options` makes a list from a field's own choices
--    with the same keys, so moving a field to a list loses no stored value.
--
-- A shared term can come back after being retired; a field's own choice
-- cannot. Only the copy kept here may bring a choice back, and only while the
-- list asks for it.

CREATE OR REPLACE FUNCTION internal.guard_model_field_option() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'options cannot be deleted' USING ERRCODE='SB072'; END IF;
 IF length(btrim(NEW.key)) NOT BETWEEN 1 AND 200 OR length(btrim(NEW.label)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'invalid option' USING ERRCODE='SB071'; END IF;
 IF TG_OP='UPDATE' AND NEW.definition_id IS DISTINCT FROM OLD.definition_id OR TG_OP='UPDATE' AND NEW.key IS DISTINCT FROM OLD.key THEN RAISE EXCEPTION 'option identity is immutable' USING ERRCODE='SB072'; END IF;
 IF TG_OP='UPDATE' AND OLD.lifecycle='retired' AND NEW.lifecycle<>'retired'
    AND coalesce(current_setting('sheetbase.term_sync', true), '') <> 'on' THEN RAISE EXCEPTION 'retirement is permanent' USING ERRCODE='SB072'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint

-- Make the options of fields that use a list match the list.
CREATE FUNCTION internal.sync_term_list_options(p_list_id uuid, p_definition_id uuid DEFAULT NULL) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_list api.term_lists;
  v_def uuid;
BEGIN
  SELECT * INTO v_list FROM api.term_lists WHERE id = p_list_id;
  IF v_list.id IS NULL THEN
    RAISE EXCEPTION 'unknown shared list' USING ERRCODE = '23503';
  END IF;
  PERFORM set_config('sheetbase.term_sync', 'on', true);
  FOR v_def IN
    SELECT d.id FROM api.record_field_definitions d
     WHERE d.workspace_id = v_list.workspace_id AND d.logical_type = 'category'
       AND d.lifecycle IN ('draft', 'active')
       AND d.category_source->>'kind' = 'vocabulary' AND d.category_source->>'vocabularyId' = p_list_id::text
       AND (p_definition_id IS NULL OR d.id = p_definition_id)
  LOOP
    INSERT INTO api.model_field_options (definition_id, key, label, display_order, lifecycle)
    SELECT v_def, t.key, t.label, t.display_order, t.lifecycle
      FROM api.term_list_terms t WHERE t.term_list_id = p_list_id
    ON CONFLICT (definition_id, key) DO UPDATE
      SET label = EXCLUDED.label, display_order = EXCLUDED.display_order,
          lifecycle = EXCLUDED.lifecycle, updated_at = now()
      WHERE (api.model_field_options.label, api.model_field_options.display_order, api.model_field_options.lifecycle)
            IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.display_order, EXCLUDED.lifecycle);
    UPDATE api.model_field_options o SET lifecycle = 'retired', updated_at = now()
     WHERE o.definition_id = v_def AND o.lifecycle <> 'retired'
       AND NOT EXISTS (SELECT 1 FROM api.term_list_terms t WHERE t.term_list_id = p_list_id AND t.key = o.key);
  END LOOP;
  PERFORM set_config('sheetbase.term_sync', 'off', true);
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.sync_term_list_options(uuid, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.sync_term_list_options(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION internal.trg_term_sync_list() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  PERFORM internal.sync_term_list_options(NEW.term_list_id);
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.trg_term_sync_list() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.trg_term_sync_list() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER term_list_terms_sync AFTER INSERT OR UPDATE ON api.term_list_terms
  FOR EACH ROW EXECUTE FUNCTION internal.trg_term_sync_list();
--> statement-breakpoint

CREATE FUNCTION internal.trg_field_term_list() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF NEW.category_source->>'kind' = 'vocabulary'
     AND NEW.category_source->>'vocabularyId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    IF NOT EXISTS (SELECT 1 FROM api.term_lists l
                    WHERE l.id = (NEW.category_source->>'vocabularyId')::uuid AND l.workspace_id = NEW.workspace_id) THEN
      RAISE EXCEPTION 'unknown shared list' USING ERRCODE = '23503';
    END IF;
    PERFORM internal.sync_term_list_options((NEW.category_source->>'vocabularyId')::uuid, NEW.id);
  ELSIF NEW.category_source->>'kind' = 'vocabulary' THEN
    RAISE EXCEPTION 'a shared list is chosen by its id' USING ERRCODE = '22023';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.trg_field_term_list() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.trg_field_term_list() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER record_field_definitions_term_list AFTER INSERT OR UPDATE OF category_source ON api.record_field_definitions
  FOR EACH ROW EXECUTE FUNCTION internal.trg_field_term_list();
--> statement-breakpoint


-- The reader gives each term its id, so a screen can change a term it lists.
CREATE OR REPLACE FUNCTION internal.term_list_terms_json(p_list_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'key', t.key, 'label', t.label, 'description', t.description, 'lifecycle', t.lifecycle,
           'ontology', t.ontology, 'shortForm', t.short_form, 'iri', t.iri, 'ontologyLabel', t.ontology_label)
         ORDER BY t.display_order, t.key), '[]'::jsonb)
    FROM api.term_list_terms t WHERE t.term_list_id = p_list_id
$$;
--> statement-breakpoint

-- A list made from a field's own choices, with the same keys, so no stored
-- value changes when the field starts to use it.
CREATE FUNCTION api.create_term_list_from_options(
    p_definition_id uuid, p_key text, p_label text, p_description text DEFAULT NULL
) RETURNS api.term_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_def api.record_field_definitions;
  v_list api.term_lists;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_def FROM api.record_field_definitions WHERE id = p_definition_id AND workspace_id = v_ws;
  IF v_def.id IS NULL THEN
    RAISE EXCEPTION 'field not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_def.logical_type <> 'category' THEN
    RAISE EXCEPTION 'only a field with choices can make a list' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM api.model_field_options o WHERE o.definition_id = v_def.id AND length(o.key) > 100) THEN
    RAISE EXCEPTION 'a shared term key is up to 100 characters' USING ERRCODE = '22023';
  END IF;
  v_list := api.create_term_list(p_key, p_label, p_description);
  INSERT INTO api.term_list_terms (term_list_id, workspace_id, key, label, display_order, lifecycle)
  SELECT v_list.id, v_ws, o.key, o.label, o.display_order, o.lifecycle
    FROM api.model_field_options o WHERE o.definition_id = v_def.id;
  RETURN v_list;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.create_term_list_from_options(uuid, text, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_term_list_from_options(uuid, text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_term_list_from_options(uuid, text, text, text) TO authenticated;
--> statement-breakpoint

-- Pipeline action for the call above.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_term_list_from_options', '{"operation":"create_term_list_from_options","rpc":"create_term_list_from_options","label":"Make a shared list from a field’s choices","description":"Makes a shared list from the choices of a record field, keeping each choice’s key, name, order and whether it is retired, so no stored value changes. It does not change the field: to make the field use the list, set its choices source to `{ \"kind\": \"vocabulary\", \"vocabularyId\": <the list’s id> }` in a new version of its model. Once a field uses a list, its choices follow the list. Needs to edit the schema. Returns the list. Sends `term_list.created`.","arguments":[{"name":"p_definition_id","type":"uuid","required":true,"nullable":false},{"name":"p_key","type":"text","required":true,"nullable":false},{"name":"p_label","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
