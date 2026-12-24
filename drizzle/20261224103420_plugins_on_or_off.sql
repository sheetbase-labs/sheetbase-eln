-- A plugin is on or off as a whole.
--
-- Plugins used to let an administrator switch single parts (actions, panels,
-- field types ...) off while the rest stayed on. Nothing needed it: agent
-- action policies already decide which plugin actions an agent may run, and
-- no permission, connection or record depends on one part being off. So the
-- part switches go, everywhere.
--
-- A plugin that is on with some parts switched off is switched off as a whole,
-- so nothing a lab turned off comes back on by itself. `off_reason` says why,
-- and the plugin's page shows it until someone switches the plugin on again.

ALTER TABLE api.extensions ADD COLUMN off_reason text;
--> statement-breakpoint
ALTER TABLE api.extensions ADD CONSTRAINT chk_extensions_off_reason
  CHECK (off_reason IS NULL OR off_reason = 'parts-were-off');
--> statement-breakpoint
UPDATE api.extensions
   SET status = 'disabled', off_reason = 'parts-were-off', updated_at = now()
 WHERE status = 'enabled' AND cardinality(disabled_points) > 0;
--> statement-breakpoint

-- The steward view lists the plugin's columns by name; rebuild it without the
-- old column before the column goes.
SELECT internal.register_reporting_view('plugins', 'plugins', 'Plugins',
  'The plugins installed in the workspace, their version and whether they are on.',
  'extensions',
  ARRAY['id','key','name','version','source','status','off_reason','manifest','created_at','updated_at','created_by_user_id','updated_by_user_id']);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION internal.check_plugin_field_type(p_workspace uuid, p_model text, p_field text, p_label text, p_logical text, p_value jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_type jsonb;
  v_text text := p_value #>> '{}';
  v_num numeric;
  v_title text;
BEGIN
  SELECT t INTO v_type
    FROM api.field_plugin_types l
    JOIN api.extensions e ON e.workspace_id = l.workspace_id AND e.key = l.plugin_key
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(e.manifest->'contributions'->'field-types', '[]'::jsonb)) t
   WHERE l.workspace_id = p_workspace AND l.kind = p_model AND l.field_name = p_field
     AND e.status = 'enabled'
     AND t->>'id' = l.type_id
   LIMIT 1;
  IF v_type IS NULL OR v_text IS NULL OR v_text = '' THEN RETURN; END IF;
  v_title := coalesce(v_type->>'title', 'this type');
  IF p_logical = 'text' THEN
    IF v_type ? 'minLength' AND length(v_text) < (v_type->>'minLength')::integer THEN
      RAISE EXCEPTION '%: use at least % characters.', p_label, v_type->>'minLength' USING ERRCODE = 'SB071';
    END IF;
    IF v_type ? 'maxLength' AND length(v_text) > (v_type->>'maxLength')::integer THEN
      RAISE EXCEPTION '%: use at most % characters.', p_label, v_type->>'maxLength' USING ERRCODE = 'SB071';
    END IF;
    IF v_type ? 'pattern' THEN
      BEGIN
        IF NOT (v_text ~ (v_type->>'pattern')) THEN
          RAISE EXCEPTION '%: %', p_label,
            coalesce(v_type->>'patternMessage', 'that does not look like ' || v_title || '.')
            USING ERRCODE = 'SB071';
        END IF;
      EXCEPTION WHEN invalid_regular_expression THEN
        NULL; -- a pattern the database cannot read is not applied here; the form still checks it
      END;
    END IF;
  ELSIF p_logical IN ('integer', 'decimal') THEN
    v_num := v_text::numeric;
    IF v_type ? 'min' AND v_num < (v_type->>'min')::numeric THEN
      RAISE EXCEPTION '%: use % or more.', p_label, v_type->>'min' USING ERRCODE = 'SB071';
    END IF;
    IF v_type ? 'max' AND v_num > (v_type->>'max')::numeric THEN
      RAISE EXCEPTION '%: use % or less.', p_label, v_type->>'max' USING ERRCODE = 'SB071';
    END IF;
  END IF;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.set_field_plugin_type(p_kind text, p_field_name text, p_plugin_key text, p_type_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_workspace_id uuid := api.current_workspace_id();
  v_ext api.extensions;
  v_rows integer;
BEGIN
  PERFORM api.require_capability(v_workspace_id, 'schema.edit');
  IF NOT EXISTS (SELECT 1 FROM api.record_field_definitions d
                  WHERE d.workspace_id = v_workspace_id AND d.kind = p_kind
                    AND d.field_name = p_field_name) THEN
    RAISE EXCEPTION 'field not found' USING ERRCODE = 'SB036';
  END IF;
  IF p_plugin_key IS NULL THEN
    DELETE FROM api.field_plugin_types
     WHERE workspace_id = v_workspace_id AND kind = p_kind AND field_name = p_field_name;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      PERFORM internal.emit_change_event(v_workspace_id, 'extension',
        md5(v_workspace_id::text || ':' || p_kind || ':' || p_field_name)::uuid,
        'update', NULL, NULL,
        jsonb_build_object('change', 'field_type_removed', 'modelKey', p_kind, 'fieldName', p_field_name));
    END IF;
    RETURN false;
  END IF;
  SELECT * INTO v_ext FROM api.extensions
   WHERE workspace_id = v_workspace_id AND key = p_plugin_key;
  IF v_ext IS NULL OR v_ext.status <> 'enabled'
     OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(coalesce(v_ext.manifest->'contributions'->'field-types', '[]'::jsonb)) t
        WHERE t->>'id' = p_type_id) THEN
    RAISE EXCEPTION 'that plugin does not offer this field type' USING ERRCODE = 'SB036';
  END IF;
  INSERT INTO api.field_plugin_types (workspace_id, kind, field_name, plugin_key, type_id, created_by_user_id)
  VALUES (v_workspace_id, p_kind, p_field_name, p_plugin_key, p_type_id, api.current_user_id())
  ON CONFLICT (workspace_id, kind, field_name) DO UPDATE
     SET plugin_key = excluded.plugin_key, type_id = excluded.type_id;
  PERFORM internal.emit_change_event(v_workspace_id, 'extension', v_ext.id,
    'update', NULL, NULL,
    jsonb_build_object('change', 'field_type_applied', 'extensionKey', p_plugin_key, 'typeId', p_type_id,
                       'modelKey', p_kind, 'fieldName', p_field_name));
  RETURN true;
END $function$;
--> statement-breakpoint

DROP FUNCTION api.set_extension_point_enabled(uuid, uuid, text, boolean);
--> statement-breakpoint
ALTER TABLE api.extensions DROP CONSTRAINT chk_extensions_disabled_points;
--> statement-breakpoint
ALTER TABLE api.extensions DROP COLUMN disabled_points;
--> statement-breakpoint

-- Switching the plugin on clears the note.
CREATE OR REPLACE FUNCTION api.enable_extension(p_workspace_id uuid, p_extension_id uuid)
 RETURNS api.extensions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v api.extensions;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE = 'SB033';
  END IF;
  PERFORM api.require_capability(p_workspace_id, 'extensions.manage');
  SELECT * INTO v FROM api.extensions
   WHERE id = p_extension_id AND workspace_id = p_workspace_id FOR UPDATE;
  IF v IS NULL THEN
    RAISE EXCEPTION 'extension not found' USING ERRCODE = 'SB036';
  END IF;
  IF v.status = 'enabled' THEN
    RETURN v;
  END IF;
  UPDATE api.extensions SET
    status = 'enabled',
    off_reason = NULL,
    updated_at = now(),
    updated_by_user_id = api.current_user_id()
  WHERE id = p_extension_id
  RETURNING * INTO v;
  RETURN v;
END $function$;
--> statement-breakpoint

DELETE FROM api.agent_action_policies WHERE action_key = 'sheetbase.plugin.set_point';
--> statement-breakpoint
DELETE FROM internal.webhook_event_names
 WHERE name IN ('extension.point.enabled', 'extension.point.disabled');
