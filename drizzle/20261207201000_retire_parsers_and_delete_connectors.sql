-- Take an old parser out of use, and delete a connector you no longer need.
--
-- A parser version that was approved and is now retired keeps its approval
-- (who approved it and when), so imports that used it stay explainable. A
-- retired version is never picked for a new import (the import function
-- already refuses it). A whole parser can be deleted only when nothing was ever
-- imported with it; otherwise retire its versions and keep the history.

ALTER TABLE api.parser_versions DROP CONSTRAINT chk_parser_versions_approved;
--> statement-breakpoint
ALTER TABLE api.parser_versions ADD CONSTRAINT chk_parser_versions_approved
  CHECK (approved_at IS NULL OR status IN ('approved', 'retired'));
--> statement-breakpoint

CREATE FUNCTION api.retire_parser_version(p_parser_version_id uuid) RETURNS api.parser_versions
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE v api.parser_versions;
BEGIN
  SELECT * INTO v FROM api.parser_versions
   WHERE id = p_parser_version_id AND workspace_id = api.current_workspace_id()
     AND api.is_workspace_writer(workspace_id) AND api.has_write_actor() FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'parser version not found' USING ERRCODE = 'SB106'; END IF;
  IF NOT api.has_capability(v.workspace_id, 'schema.publish') THEN
    RAISE EXCEPTION 'not permitted to retire a parser' USING ERRCODE = '42501'; END IF;
  IF v.status = 'retired' THEN RETURN v; END IF;
  UPDATE api.parser_versions SET status = 'retired', updated_at = now()
   WHERE id = v.id RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.retire_parser_version(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.retire_parser_version(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.retire_parser_version(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.delete_parser(p_parser_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE p api.parsers;
BEGIN
  SELECT * INTO p FROM api.parsers
   WHERE id = p_parser_id AND workspace_id = api.current_workspace_id()
     AND api.is_workspace_writer(workspace_id) AND api.has_write_actor() FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'parser not found' USING ERRCODE = 'SB106'; END IF;
  IF NOT api.has_capability(p.workspace_id, 'schema.publish') THEN
    RAISE EXCEPTION 'not permitted to delete a parser' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM internal.builtin_parser_catalogue() c WHERE c.key = p.key) THEN
    RAISE EXCEPTION 'A built-in reader cannot be deleted. Retire its versions instead.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM api.dataset_imports i WHERE i.parser_id = p.id) THEN
    RAISE EXCEPTION 'Files were imported with this parser, so it stays for the record. Retire its versions instead.' USING ERRCODE = '22023'; END IF;
  DELETE FROM api.parsers WHERE id = p.id;
  RETURN jsonb_build_object('id', p.id, 'key', p.key, 'deleted', true);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_parser(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_parser(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_parser(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.delete_connector(p_workspace_id uuid, p_connector_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE v api.connectors;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id THEN
    RAISE EXCEPTION 'wrong workspace' USING ERRCODE = 'SB033';
  END IF;
  PERFORM api.require_capability(p_workspace_id, 'integrations.manage');
  SELECT * INTO v FROM api.connectors
   WHERE id = p_connector_id AND workspace_id = p_workspace_id FOR UPDATE;
  IF v.id IS NULL THEN
    RAISE EXCEPTION 'connector not found' USING ERRCODE = 'SB036';
  END IF;
  IF EXISTS (
    SELECT 1 FROM api.dataset_imports i
      JOIN api.connector_runs r ON r.id = i.connector_run_id
     WHERE r.connector_id = v.id
  ) THEN
    RAISE EXCEPTION 'Data was imported through this connector, so it stays for the record. Archive it instead.' USING ERRCODE = '22023';
  END IF;
  DELETE FROM api.connectors WHERE id = v.id;
  RETURN jsonb_build_object('id', v.id, 'key', v.key, 'deleted', true);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_connector(uuid, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_connector(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_connector(uuid, uuid) TO authenticated;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('parser.version.retired'), ('parser.deleted'), ('connector.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('parser.version.retired'), ('parser.deleted'), ('connector.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('retire_parser_version', '{"operation":"retire_parser_version","rpc":"retire_parser_version","label":"Retire a parser version","description":"Takes a parser version out of use. It keeps its approval so past imports stay explainable, and is never picked for a new import. Needs permission to approve parsers. Returns the version. Sends `parser.version.retired`.","arguments":[{"name":"p_parser_version_id","type":"uuid","required":true,"nullable":false}]}'),
  ('delete_parser', '{"operation":"delete_parser","rpc":"delete_parser","label":"Delete a parser","description":"Deletes a parser you added and every version of it. Refused for the built-in readers and for any parser that files were imported with. Needs permission to approve parsers. Sends `parser.deleted`.","arguments":[{"name":"p_parser_id","type":"uuid","required":true,"nullable":false}]}'),
  ('delete_connector', '{"operation":"delete_connector","rpc":"delete_connector","label":"Delete a connector","description":"Deletes a connector with its runs and sealed secrets. Refused when data was imported through it; archive it instead. Needs integrations access. Sends `connector.deleted`.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false},{"name":"p_connector_id","type":"uuid","required":true,"nullable":false}]}')
  ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
