-- Plugins that bring their own setup.
--
-- A plugin package may carry `setup.json`: a lab setup document in the same
-- `sheetbase-setup` format the Setup file page exports (see
-- docs/api/setup-file-api.md). Installing or updating a plugin never applies it.
-- An administrator previews what it would add or change in this workspace and
-- decides item by item, through the same two functions the Setup file page
-- uses, so nothing is ever deleted or silently overwritten. Removing the plugin
-- leaves what it set up in place: the record types, templates and term lists
-- belong to the lab, and so does the data in them.

CREATE TABLE internal.extension_setup_state (
    extension_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    applied_version text NOT NULL,
    applied_hash text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    applied_by_user_id text,
    counts jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT extension_setup_state_pkey PRIMARY KEY (extension_id)
);
--> statement-breakpoint
ALTER TABLE internal.extension_setup_state OWNER TO migrator;
--> statement-breakpoint
ALTER TABLE ONLY internal.extension_setup_state
    ADD CONSTRAINT extension_setup_state_extension_id_fk FOREIGN KEY (extension_id) REFERENCES api.extensions(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY internal.extension_setup_state
    ADD CONSTRAINT extension_setup_state_workspace_id_fk FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE;
--> statement-breakpoint
REVOKE ALL ON TABLE internal.extension_setup_state FROM PUBLIC;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES ('extension.setup.applied')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES ('extension.setup.applied')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- One plugin's setup: the document, its fingerprint and where it stands.
CREATE FUNCTION internal.plugin_setup_info(p_workspace_id uuid, p_extension_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ext api.extensions;
  v_text text;
  v_doc jsonb;
  v_state internal.extension_setup_state;
  v_items integer;
BEGIN
  SELECT * INTO v_ext FROM api.extensions
   WHERE id = p_extension_id AND workspace_id = p_workspace_id;
  IF v_ext IS NULL THEN
    RAISE EXCEPTION 'extension not found' USING ERRCODE = 'SB036';
  END IF;
  SELECT files->>'setup.json' INTO v_text FROM internal.extension_packages
   WHERE extension_id = p_extension_id AND workspace_id = p_workspace_id;
  IF v_text IS NULL THEN
    RETURN jsonb_build_object('extensionId', v_ext.id, 'key', v_ext.key, 'name', v_ext.name,
      'version', v_ext.version, 'hasSetup', false, 'state', 'none', 'items', 0);
  END IF;
  v_doc := v_text::jsonb;
  SELECT coalesce(sum(jsonb_array_length(c.value)), 0)::integer INTO v_items
    FROM jsonb_each(coalesce(v_doc->'contents', '{}'::jsonb)) c
   WHERE jsonb_typeof(c.value) = 'array';
  SELECT * INTO v_state FROM internal.extension_setup_state WHERE extension_id = p_extension_id;
  RETURN jsonb_build_object('extensionId', v_ext.id, 'key', v_ext.key, 'name', v_ext.name,
    'version', v_ext.version, 'hasSetup', true, 'items', v_items,
    'state', CASE
      WHEN v_state.extension_id IS NULL THEN 'new'
      WHEN v_state.applied_hash = md5(v_text) THEN 'reviewed'
      ELSE 'changed' END,
    'appliedVersion', v_state.applied_version,
    'appliedAt', v_state.applied_at,
    'document', v_doc,
    'hash', md5(v_text));
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.plugin_setup_info(uuid, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.plugin_setup_info(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.list_plugin_setups() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_out jsonb := '[]'::jsonb;
  v_ext record;
  v_info jsonb;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'extensions.manage');
  FOR v_ext IN SELECT id FROM api.extensions WHERE workspace_id = v_ws ORDER BY key LOOP
    v_info := internal.plugin_setup_info(v_ws, v_ext.id);
    IF (v_info->>'hasSetup')::boolean THEN
      v_out := v_out || jsonb_build_array(v_info - 'document' - 'hash');
    END IF;
  END LOOP;
  RETURN v_out;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.list_plugin_setups() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_plugin_setups() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.list_plugin_setups() TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.preview_plugin_setup(p_extension_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_info jsonb;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'extensions.manage');
  v_info := internal.plugin_setup_info(v_ws, p_extension_id);
  IF NOT (v_info->>'hasSetup')::boolean THEN
    RETURN v_info;
  END IF;
  RETURN (v_info - 'document' - 'hash')
    || jsonb_build_object('preview', api.preview_lab_setup_import(v_info->'document'));
END $$;
--> statement-breakpoint
ALTER FUNCTION api.preview_plugin_setup(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.preview_plugin_setup(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.preview_plugin_setup(uuid) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.apply_plugin_setup(p_extension_id uuid, p_decisions jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_info jsonb;
  v_result jsonb;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'extensions.manage');
  v_info := internal.plugin_setup_info(v_ws, p_extension_id);
  IF NOT (v_info->>'hasSetup')::boolean THEN
    RAISE EXCEPTION 'this plugin brings no setup' USING ERRCODE = 'SB071';
  END IF;
  -- Nothing is deleted or overwritten: new items are created, differing items
  -- stay as they are unless p_decisions chooses otherwise.
  v_result := api.apply_lab_setup_import(v_info->'document', p_decisions);
  INSERT INTO internal.extension_setup_state
    (extension_id, workspace_id, applied_version, applied_hash, applied_at, applied_by_user_id, counts)
  VALUES (p_extension_id, v_ws, v_info->>'version', v_info->>'hash', now(), api.current_user_id(), v_result->'counts')
  ON CONFLICT (extension_id) DO UPDATE SET
    applied_version = excluded.applied_version,
    applied_hash = excluded.applied_hash,
    applied_at = excluded.applied_at,
    applied_by_user_id = excluded.applied_by_user_id,
    counts = excluded.counts;
  PERFORM internal.emit_change_event(v_ws, 'extension', p_extension_id, 'update', NULL, NULL,
    jsonb_build_object('change', 'setup_applied', 'extensionKey', v_info->>'key',
      'version', v_info->>'version', 'counts', v_result->'counts'));
  RETURN v_result;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.apply_plugin_setup(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.apply_plugin_setup(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.apply_plugin_setup(uuid, jsonb) TO authenticated, api_client;

--> statement-breakpoint
-- Pipeline actions for the plugin setup operations.
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('list_plugin_setups', '{"operation":"list_plugin_setups","rpc":"list_plugin_setups","label":"List plugin setups","description":"A plugin can carry its own lab setup in `setup.json`: term lists, sheet layouts, record types, workflows, notebook templates and pipelines, in the same format as the setup file. Installing or updating the plugin never applies it. Returns one entry for each installed plugin that has a setup, with `state`: `new` (not looked at yet), `reviewed` (the admin has seen this version of it) or `changed` (the plugin was updated and its setup differs from the one last reviewed). Also `items` (how many things it carries), `appliedVersion` and `appliedAt`. Needs the right to manage plugins and to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Changes nothing.","arguments":[]}'::jsonb);
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('preview_plugin_setup', '{"operation":"preview_plugin_setup","rpc":"preview_plugin_setup","label":"Preview a plugin setup","description":"A plugin can carry its own lab setup in `setup.json`: term lists, sheet layouts, record types, workflows, notebook templates and pipelines, in the same format as the setup file. Installing or updating the plugin never applies it. Compares it with this workspace, item by item: `create` (not here yet), `same`, `conflict` (here but different; `changes` lists how), `pending` (here as a draft waiting to be published) or `blocked` (`note` says why), with the `choices` that may be made. Returns the plugin''s entry from `list_plugin_setups` and `preview` as `preview_lab_setup_import` gives it. Needs the right to manage plugins and to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_extension_id","type":"uuid","required":true,"nullable":false}]}'::jsonb);
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('apply_plugin_setup', '{"operation":"apply_plugin_setup","rpc":"apply_plugin_setup","label":"Apply a plugin setup","description":"A plugin can carry its own lab setup in `setup.json`: term lists, sheet layouts, record types, workflows, notebook templates and pipelines, in the same format as the setup file. Installing or updating the plugin never applies it. Applies it the way `apply_lab_setup_import` does: items the lab lacks are created, items that differ are left alone unless `p_decisions` chooses otherwise, nothing is deleted, a field never changes type, and a record type is saved as a draft version when its publication needs approval. Preview first with `preview_plugin_setup`. Remembers which version of the setup was reviewed. Returns `{ counts, items }`. Needs the right to manage plugins and to edit record types and sheets (owners and admins). A token acts as the person it belongs to. Sends `extension.setup.applied`.","arguments":[{"name":"p_extension_id","type":"uuid","required":true,"nullable":false},{"name":"p_decisions","type":"jsonb","required":false,"nullable":true}]}'::jsonb);
