-- A store for each plugin.
--
-- A plugin keeps small pieces of its own data for the whole lab (settings it
-- chose, a counter, a cursor, the last answer of a service) under a text key.
-- Everything here is by workspace and by plugin:
--
--   * a plugin sees only its own keys: the app fixes the plugin name from the
--     plugin that is calling, so one plugin cannot read or write another's;
--   * everyone in the lab can read the table (like other lab data) and anyone
--     who can write can set a value; no one else's permission is widened;
--   * limits: a value is at most 64 KB, a plugin keeps at most 1,000 keys and
--     5 MB per workspace;
--   * the table has a workspace_id, so exports and backups carry it;
--   * removing a plugin removes what it stored (a trigger on api.extensions);
--     an upgrade is an UPDATE, so a new version keeps its data.

CREATE TABLE api.plugin_store (
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    extension_key text NOT NULL,
    key text NOT NULL,
    value jsonb NOT NULL,
    size_bytes integer NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    updated_by_user_id text,
    updated_by_credential_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT plugin_store_pkey PRIMARY KEY (workspace_id, extension_key, key),
    CONSTRAINT chk_plugin_store_plugin CHECK (extension_key ~ '^[a-z][a-z0-9-]{0,48}$'),
    CONSTRAINT chk_plugin_store_key CHECK (key ~ '^[A-Za-z0-9_.:/-]{1,200}$'),
    CONSTRAINT chk_plugin_store_size CHECK (size_bytes BETWEEN 0 AND 65536)
);
--> statement-breakpoint
ALTER TABLE api.plugin_store OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.plugin_store IS 'Small pieces of data a plugin keeps for the whole lab, by plugin and key. Removed with the plugin.';
--> statement-breakpoint
ALTER TABLE api.plugin_store ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY plugin_store_select ON api.plugin_store FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY plugin_store_select_api_client ON api.plugin_store FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.plugin_store TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('plugin_store.set'), ('plugin_store.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('plugin_store.set'), ('plugin_store.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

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
  IF position('''plugin_store''::text' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''plugin_store''::text]');
  END IF;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- Set a value. Setting the same value again changes nothing (so a retry is
-- safe). `p_expected_version` makes a compare-and-set: 0 means "only if there
-- is no value yet".
CREATE FUNCTION api.set_plugin_store_value(
    p_plugin text, p_key text, p_value jsonb, p_expected_version integer DEFAULT NULL)
    RETURNS api.plugin_store
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_claims jsonb := api.claim_probe();
  v_row api.plugin_store;
  v_size integer;
  v_keys integer;
  v_bytes bigint;
BEGIN
  IF v_ws IS NULL OR NOT api.is_workspace_writer(v_ws) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'workspace write actor required' USING ERRCODE = '42501';
  END IF;
  IF p_plugin IS NULL OR p_plugin !~ '^[a-z][a-z0-9-]{0,48}$'
     OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_.:/-]{1,200}$' THEN
    RAISE EXCEPTION 'invalid plugin or key' USING ERRCODE = '22023';
  END IF;
  IF p_value IS NULL THEN
    RAISE EXCEPTION 'a value is required; use delete_plugin_store_value to remove one' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.extensions e
                  WHERE e.workspace_id = v_ws AND e.key = p_plugin AND e.status = 'enabled') THEN
    RAISE EXCEPTION 'that plugin is not installed and switched on' USING ERRCODE = 'P0002';
  END IF;
  v_size := octet_length(p_value::text);
  IF v_size > 65536 THEN
    RAISE EXCEPTION 'a stored value can be at most 64 KB' USING ERRCODE = '54000';
  END IF;
  SELECT * INTO v_row FROM api.plugin_store
   WHERE workspace_id = v_ws AND extension_key = p_plugin AND key = p_key FOR UPDATE;
  IF v_row.key IS NOT NULL THEN
    IF p_expected_version IS NOT NULL AND p_expected_version IS DISTINCT FROM v_row.version THEN
      RAISE EXCEPTION 'changed since you read it (now version %)', v_row.version USING ERRCODE = '40001';
    END IF;
    IF v_row.value = p_value THEN
      RETURN v_row;
    END IF;
  ELSIF p_expected_version IS NOT NULL AND p_expected_version <> 0 THEN
    RAISE EXCEPTION 'changed since you read it (nothing stored there now)' USING ERRCODE = '40001';
  END IF;
  SELECT count(*), coalesce(sum(size_bytes), 0) INTO v_keys, v_bytes
    FROM api.plugin_store WHERE workspace_id = v_ws AND extension_key = p_plugin AND key <> p_key;
  IF v_keys >= 1000 THEN
    RAISE EXCEPTION 'a plugin can keep at most 1000 keys' USING ERRCODE = '54000';
  END IF;
  IF v_bytes + v_size > 5242880 THEN
    RAISE EXCEPTION 'a plugin can keep at most 5 MB' USING ERRCODE = '54000';
  END IF;
  INSERT INTO api.plugin_store (workspace_id, extension_key, key, value, size_bytes,
                                updated_by_user_id, updated_by_credential_id)
  VALUES (v_ws, p_plugin, p_key, p_value, v_size,
          v_claims->>'sub', nullif(v_claims->>'credential_id', '')::uuid)
  ON CONFLICT (workspace_id, extension_key, key) DO UPDATE
     SET value = excluded.value, size_bytes = excluded.size_bytes,
         version = api.plugin_store.version + 1, updated_at = now(),
         updated_by_user_id = excluded.updated_by_user_id,
         updated_by_credential_id = excluded.updated_by_credential_id
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'plugin_store', gen_random_uuid(), 'update', NULL, NULL,
    jsonb_build_object('plugin', v_row.extension_key, 'key', v_row.key,
                       'version', v_row.version, 'size_bytes', v_row.size_bytes, 'event', 'set'));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_plugin_store_value(text, text, jsonb, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_plugin_store_value(text, text, jsonb, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_plugin_store_value(text, text, jsonb, integer) TO authenticated;
--> statement-breakpoint

-- Remove a value. Removing one that is not there changes nothing.
CREATE FUNCTION api.delete_plugin_store_value(p_plugin text, p_key text)
    RETURNS api.plugin_store
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.plugin_store;
BEGIN
  IF v_ws IS NULL OR NOT api.is_workspace_writer(v_ws) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'workspace write actor required' USING ERRCODE = '42501';
  END IF;
  DELETE FROM api.plugin_store
   WHERE workspace_id = v_ws AND extension_key = p_plugin AND key = p_key
  RETURNING * INTO v_row;
  IF v_row.key IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'plugin_store', gen_random_uuid(), 'delete', NULL, NULL,
    jsonb_build_object('plugin', v_row.extension_key, 'key', v_row.key,
                       'version', v_row.version, 'size_bytes', v_row.size_bytes, 'event', 'deleted'));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_plugin_store_value(text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_plugin_store_value(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.delete_plugin_store_value(text, text) TO authenticated;
--> statement-breakpoint

-- Removing a plugin removes what it stored. An upgrade is an UPDATE of the
-- plugin's row, so it keeps its data.
CREATE FUNCTION internal.plugin_store_drop_with_plugin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  DELETE FROM api.plugin_store WHERE workspace_id = OLD.workspace_id AND extension_key = OLD.key;
  RETURN OLD;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.plugin_store_drop_with_plugin() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.plugin_store_drop_with_plugin() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER plugin_store_drop_with_plugin AFTER DELETE ON api.extensions
    FOR EACH ROW EXECUTE FUNCTION internal.plugin_store_drop_with_plugin();

--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_plugin_store_value', '{"operation":"set_plugin_store_value","rpc":"set_plugin_store_value","label":"Keep a value for a plugin","description":"Keeps a value (any JSON, up to 64 KB) for a plugin under a key, for the whole lab. Setting the same value again changes nothing, so a retry is safe. A plugin keeps at most 1,000 keys and 5 MB. `p_expected_version` makes it a compare-and-set: the `version` you read, or 0 for \"only if nothing is there yet\"; if the value changed since, it is refused (40001). The plugin has to be installed and switched on. Anyone who can write can set one; a plugin that calls this from its own code is kept to its own key by Sheetbase. Returns the entry. Sends `plugin_store.set`.","arguments":[{"name":"p_plugin","type":"text","required":true,"nullable":false},{"name":"p_key","type":"text","required":true,"nullable":false},{"name":"p_value","type":"jsonb","required":true,"nullable":false},{"name":"p_expected_version","type":"integer","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint

INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_plugin_store_value', '{"operation":"delete_plugin_store_value","rpc":"delete_plugin_store_value","label":"Remove a value from a plugin’s store","description":"Removes one value a plugin kept. Removing one that is not there changes nothing and returns null. Returns the removed entry. Sends `plugin_store.deleted`.","arguments":[{"name":"p_plugin","type":"text","required":true,"nullable":false},{"name":"p_key","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
