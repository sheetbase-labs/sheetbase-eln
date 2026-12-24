-- Keys a lab trusts to sign plugins.
--
-- A plugin may carry a signature (plugin.sig). Which signers an install trusts
-- came only from a file shipped with the app. A lab can now add its own, for
-- itself or for a supplier, and remove one again. Adding or removing a key
-- changes who the lab trusts to sign code, so it is a person's act in
-- Settings (not an API token's or an agent's) and is recorded as a change
-- event, which is the audit trail. Removing a key never switches a plugin off:
-- the plugins it signed stay on and are shown as signed by a key that is no
-- longer trusted.

CREATE TABLE internal.plugin_trusted_keys (
    workspace_id uuid NOT NULL,
    key_id text NOT NULL,
    name text NOT NULL,
    public_key text NOT NULL,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    added_by_user_id text,
    CONSTRAINT plugin_trusted_keys_pkey PRIMARY KEY (workspace_id, key_id)
);
--> statement-breakpoint
ALTER TABLE internal.plugin_trusted_keys OWNER TO migrator;
--> statement-breakpoint
ALTER TABLE ONLY internal.plugin_trusted_keys
    ADD CONSTRAINT plugin_trusted_keys_workspace_id_fk FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE;
--> statement-breakpoint
REVOKE ALL ON TABLE internal.plugin_trusted_keys FROM PUBLIC;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('extension.trusted_key.added'), ('extension.trusted_key.removed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('extension.trusted_key.added'), ('extension.trusted_key.removed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

CREATE FUNCTION api.list_plugin_trusted_keys() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
BEGIN
  IF v_ws IS NULL OR NOT api.is_workspace_member(v_ws) THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'keyId', k.key_id, 'name', k.name, 'publicKey', k.public_key,
      'addedAt', k.added_at, 'addedBy', k.added_by_user_id) ORDER BY k.name, k.key_id)
      FROM internal.plugin_trusted_keys k WHERE k.workspace_id = v_ws), '[]'::jsonb);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.list_plugin_trusted_keys() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_plugin_trusted_keys() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.list_plugin_trusted_keys() TO authenticated, api_client;
--> statement-breakpoint

-- A person adds a key: the raw 32-byte Ed25519 public key, in base64.
CREATE FUNCTION api.add_plugin_trusted_key(p_name text, p_public_key text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_name text := btrim(coalesce(p_name, ''));
  v_key text := btrim(coalesce(p_public_key, ''));
  v_raw bytea;
  v_id text;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'extensions.manage');
  IF v_name = '' OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'give the signer a name of up to 80 characters' USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_raw := decode(v_key, 'base64');
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'the public key is not base64' USING ERRCODE = '22023';
  END;
  IF length(v_raw) <> 32 THEN
    RAISE EXCEPTION 'a public key is 32 bytes (44 characters of base64)' USING ERRCODE = '22023';
  END IF;
  v_id := left(encode(sha256(v_raw), 'hex'), 16);
  IF EXISTS (SELECT 1 FROM internal.plugin_trusted_keys WHERE workspace_id = v_ws AND key_id = v_id) THEN
    RAISE EXCEPTION 'this key is already trusted' USING ERRCODE = '23505';
  END IF;
  INSERT INTO internal.plugin_trusted_keys (workspace_id, key_id, name, public_key, added_by_user_id)
  VALUES (v_ws, v_id, v_name, encode(v_raw, 'base64'), api.current_user_id());
  PERFORM internal.emit_change_event(v_ws, 'extension', gen_random_uuid(), 'update', NULL, NULL,
    jsonb_build_object('change', 'trusted_key_added', 'keyId', v_id, 'name', v_name));
  RETURN jsonb_build_object('keyId', v_id, 'name', v_name);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.add_plugin_trusted_key(text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.add_plugin_trusted_key(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.add_plugin_trusted_key(text, text) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.remove_plugin_trusted_key(p_key_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row internal.plugin_trusted_keys;
BEGIN
  IF v_ws IS NULL THEN
    RAISE EXCEPTION 'no workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM api.require_capability(v_ws, 'extensions.manage');
  DELETE FROM internal.plugin_trusted_keys
   WHERE workspace_id = v_ws AND key_id = p_key_id
  RETURNING * INTO v_row;
  IF v_row.key_id IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'extension', gen_random_uuid(), 'update', NULL, NULL,
    jsonb_build_object('change', 'trusted_key_removed', 'keyId', v_row.key_id, 'name', v_row.name));
  RETURN jsonb_build_object('keyId', v_row.key_id, 'name', v_row.name);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.remove_plugin_trusted_key(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.remove_plugin_trusted_key(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.remove_plugin_trusted_key(text) TO authenticated;

--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('list_plugin_trusted_keys', '{"operation":"list_plugin_trusted_keys","rpc":"list_plugin_trusted_keys","label":"List the signers a lab trusts","description":"A plugin can carry a signature. This lists the keys an administrator added to this lab (`keyId`, `name`, `publicKey`, `addedAt`, `addedBy`). Keys that ship with the install are not here; `GET /api/plugins/trust` lists both and says which plugins each signed. Anyone in the lab can read it. Adding and removing a key is a person’s act in Settings, recorded in the audit trail, and is not offered to tokens, agents or pipelines. Changes nothing.","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
