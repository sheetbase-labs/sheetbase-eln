-- Roles a workspace makes itself.
--
-- A custom role starts from one of the built-in roles (its "base"): everything
-- the base role can do in the database still works the same way, because a
-- person who holds the custom role keeps that base role as their `role`. What
-- the custom role changes is what the Roles page decides: which settings areas
-- they can open and which kinds of work they can do. Those choices are stored
-- with the built-in roles' choices, keyed `custom:<id>`, and where a custom
-- role has no choice of its own the base role's choice (or default) applies.
-- Only the workspace owner makes, renames, deletes or hands out custom roles.

CREATE TABLE api.custom_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    workspace_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    base_role text NOT NULL,
    created_by_user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT custom_roles_pkey PRIMARY KEY (id),
    CONSTRAINT chk_custom_roles_name CHECK (length(btrim(name)) BETWEEN 1 AND 60),
    CONSTRAINT chk_custom_roles_description CHECK (description IS NULL OR length(description) <= 400),
    CONSTRAINT chk_custom_roles_base CHECK (base_role IN ('admin', 'steward', 'member', 'scientist', 'analyst', 'reviewer', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE api.custom_roles OWNER TO migrator;
--> statement-breakpoint
ALTER TABLE ONLY api.custom_roles
    ADD CONSTRAINT custom_roles_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES api.workspaces(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY api.custom_roles
    ADD CONSTRAINT custom_roles_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES internal."user"(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX custom_roles_workspace_name_key ON api.custom_roles (workspace_id, lower(btrim(name)));
--> statement-breakpoint
ALTER TABLE api.custom_roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY custom_roles_read ON api.custom_roles FOR SELECT TO authenticated
  USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
GRANT SELECT ON TABLE api.custom_roles TO authenticated;
--> statement-breakpoint

ALTER TABLE api.workspace_memberships ADD COLUMN custom_role_id uuid;
--> statement-breakpoint
ALTER TABLE ONLY api.workspace_memberships
    ADD CONSTRAINT workspace_memberships_custom_role_id_fkey FOREIGN KEY (custom_role_id) REFERENCES api.custom_roles(id) ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX workspace_memberships_custom_role_idx ON api.workspace_memberships (custom_role_id) WHERE custom_role_id IS NOT NULL;
--> statement-breakpoint

-- A person whose built-in role changes any other way (SCIM, sign-in groups, an
-- invitation) is no longer on the custom role.
CREATE FUNCTION internal.drop_custom_role_on_role_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NEW.custom_role_id IS NOT DISTINCT FROM OLD.custom_role_id THEN
    NEW.custom_role_id := NULL;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.drop_custom_role_on_role_change() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER drop_custom_role_on_role_change BEFORE UPDATE OF role ON api.workspace_memberships
  FOR EACH ROW EXECUTE FUNCTION internal.drop_custom_role_on_role_change();
--> statement-breakpoint

ALTER TABLE api.settings_access DROP CONSTRAINT chk_settings_access_role;
--> statement-breakpoint
ALTER TABLE api.settings_access ADD CONSTRAINT chk_settings_access_role CHECK (
  role IN ('admin', 'steward', 'member', 'scientist', 'analyst', 'reviewer', 'viewer')
  OR role ~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
--> statement-breakpoint

-- The key the signed-in person's custom role is stored under, if they have one.
CREATE FUNCTION internal.custom_role_key(p_workspace_id uuid) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT 'custom:' || m.custom_role_id::text
    FROM api.workspace_memberships m
   WHERE m.workspace_id = p_workspace_id AND m.user_id = api.current_user_id()
     AND m.suspended_at IS NULL AND m.custom_role_id IS NOT NULL
$$;
--> statement-breakpoint
ALTER FUNCTION internal.custom_role_key(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.custom_role_key(uuid) FROM PUBLIC;
--> statement-breakpoint

-- Look for the custom role's own choice first, then the base role's.
DO $patch$
DECLARE
  v_def text;
  v_new text;
BEGIN
  v_def := pg_get_functiondef('api.settings_access_level(uuid,text)'::regprocedure);
  v_new := replace(v_def,
    'AND s.area = p_area AND s.role = v_role;',
    'AND s.area = p_area AND s.role IN (v_role, internal.custom_role_key(p_workspace_id)) ORDER BY (s.role = v_role) LIMIT 1;');
  IF v_new = v_def THEN RAISE EXCEPTION 'settings_access_level did not change'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('api.has_capability(uuid,text)'::regprocedure);
  v_new := replace(v_def,
    'AND s.area = ''work_'' || substr(p_capability, 6) AND s.role = v_role;',
    'AND s.area = ''work_'' || substr(p_capability, 6) AND s.role IN (v_role, internal.custom_role_key(p_workspace_id)) ORDER BY (s.role = v_role) LIMIT 1;');
  IF v_new = v_def THEN RAISE EXCEPTION 'has_capability did not change'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('api.change_member_role(uuid,text,text,uuid)'::regprocedure);
  v_new := replace(v_def,
    'SET role=p_new_role,client_id=p_client_id,updated_at=now()',
    'SET role=p_new_role,client_id=p_client_id,custom_role_id=NULL,updated_at=now()');
  IF v_new = v_def THEN RAISE EXCEPTION 'change_member_role did not change'; END IF;
  EXECUTE v_new;
END
$patch$;
--> statement-breakpoint

CREATE FUNCTION api.create_custom_role(p_name text, p_base_role text, p_description text DEFAULT NULL::text) RETURNS api.custom_roles
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_name text := btrim(p_name);
  v api.custom_roles;
BEGIN
  IF v_workspace IS NULL OR NOT api.has_capability(v_workspace, 'workspace.admin') THEN
    RAISE EXCEPTION 'Workspace administrator required' USING ERRCODE = '42501';
  END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'A role name is 1 to 60 characters.' USING ERRCODE = '22023';
  END IF;
  IF lower(v_name) IN ('owner', 'admin', 'administrator', 'workspace admin', 'member', 'steward', 'data steward', 'scientist', 'analyst', 'reviewer', 'viewer', 'client viewer', 'client_viewer') THEN
    RAISE EXCEPTION 'That name is already a built-in role.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM api.custom_roles WHERE workspace_id = v_workspace AND lower(btrim(name)) = lower(v_name)) THEN
    RAISE EXCEPTION 'A role with that name already exists.' USING ERRCODE = '23505';
  END IF;
  INSERT INTO api.custom_roles (workspace_id, name, description, base_role, created_by_user_id)
  VALUES (v_workspace, v_name, nullif(btrim(p_description), ''), p_base_role, api.current_user_id())
  RETURNING * INTO v;
  PERFORM internal.emit_change_event(v_workspace, 'workspace_settings', v_workspace, 'update', NULL, NULL,
    jsonb_build_object('effect', 'custom_role.created', 'roleId', v.id, 'name', v.name, 'baseRole', v.base_role));
  RETURN v;
END $$;
--> statement-breakpoint

CREATE FUNCTION api.update_custom_role(p_role_id uuid, p_name text DEFAULT NULL::text, p_description text DEFAULT NULL::text) RETURNS api.custom_roles
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_name text := nullif(btrim(p_name), '');
  v api.custom_roles;
BEGIN
  IF v_workspace IS NULL OR NOT api.has_capability(v_workspace, 'workspace.admin') THEN
    RAISE EXCEPTION 'Workspace administrator required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM api.custom_roles WHERE id = p_role_id AND workspace_id = v_workspace FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'role not found' USING ERRCODE = 'P0002'; END IF;
  IF v_name IS NOT NULL THEN
    IF length(v_name) > 60 THEN RAISE EXCEPTION 'A role name is 1 to 60 characters.' USING ERRCODE = '22023'; END IF;
    IF lower(v_name) IN ('owner', 'admin', 'administrator', 'workspace admin', 'member', 'steward', 'data steward', 'scientist', 'analyst', 'reviewer', 'viewer', 'client viewer', 'client_viewer') THEN
      RAISE EXCEPTION 'That name is already a built-in role.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM api.custom_roles WHERE workspace_id = v_workspace AND id <> v.id AND lower(btrim(name)) = lower(v_name)) THEN
      RAISE EXCEPTION 'A role with that name already exists.' USING ERRCODE = '23505';
    END IF;
  END IF;
  UPDATE api.custom_roles
     SET name = coalesce(v_name, name),
         description = CASE WHEN p_description IS NULL THEN description ELSE nullif(btrim(p_description), '') END,
         updated_at = now()
   WHERE id = v.id RETURNING * INTO v;
  PERFORM internal.emit_change_event(v_workspace, 'workspace_settings', v_workspace, 'update', NULL, NULL,
    jsonb_build_object('effect', 'custom_role.updated', 'roleId', v.id, 'name', v.name));
  RETURN v;
END $$;
--> statement-breakpoint

CREATE FUNCTION api.delete_custom_role(p_role_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v api.custom_roles;
  v_people integer;
BEGIN
  IF v_workspace IS NULL OR NOT api.has_capability(v_workspace, 'workspace.admin') THEN
    RAISE EXCEPTION 'Workspace administrator required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v FROM api.custom_roles WHERE id = p_role_id AND workspace_id = v_workspace FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'role not found' USING ERRCODE = 'P0002'; END IF;
  SELECT count(*) INTO v_people FROM api.workspace_memberships WHERE custom_role_id = v.id;
  IF v_people > 0 THEN
    RAISE EXCEPTION '% still hold this role. Give them another role first.', v_people USING ERRCODE = '22023';
  END IF;
  DELETE FROM api.settings_access WHERE workspace_id = v_workspace AND role = 'custom:' || v.id::text;
  DELETE FROM api.custom_roles WHERE id = v.id;
  PERFORM internal.emit_change_event(v_workspace, 'workspace_settings', v_workspace, 'update', NULL, NULL,
    jsonb_build_object('effect', 'custom_role.deleted', 'roleId', v.id, 'name', v.name));
  RETURN jsonb_build_object('id', v.id, 'name', v.name, 'deleted', true);
END $$;
--> statement-breakpoint

CREATE FUNCTION api.assign_custom_role(p_user_id text, p_custom_role_id uuid DEFAULT NULL::uuid) RETURNS api.workspace_memberships
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  m api.workspace_memberships;
  r api.custom_roles;
BEGIN
  IF v_workspace IS NULL OR NOT api.has_capability(v_workspace, 'workspace.admin') THEN
    RAISE EXCEPTION 'Workspace administrator required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id = api.current_user_id() THEN
    RAISE EXCEPTION 'You cannot change your own role.' USING ERRCODE = 'SB050';
  END IF;
  SELECT * INTO m FROM api.workspace_memberships WHERE workspace_id = v_workspace AND user_id = p_user_id FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'member not found' USING ERRCODE = 'SB052'; END IF;
  IF m.role IN ('owner', 'client_viewer') THEN
    RAISE EXCEPTION 'An owner or an outside client cannot have a custom role.' USING ERRCODE = '22023';
  END IF;
  IF p_custom_role_id IS NULL THEN
    UPDATE api.workspace_memberships SET custom_role_id = NULL, updated_at = now() WHERE id = m.id RETURNING * INTO m;
  ELSE
    SELECT * INTO r FROM api.custom_roles WHERE id = p_custom_role_id AND workspace_id = v_workspace;
    IF r.id IS NULL THEN RAISE EXCEPTION 'role not found' USING ERRCODE = 'P0002'; END IF;
    UPDATE api.workspace_memberships SET role = r.base_role, custom_role_id = r.id, updated_at = now()
     WHERE id = m.id RETURNING * INTO m;
  END IF;
  PERFORM internal.emit_change_event(v_workspace, 'workspace_settings', v_workspace, 'update', NULL, NULL,
    jsonb_build_object('effect', 'member_custom_role', 'userId', p_user_id, 'customRoleId', p_custom_role_id));
  RETURN m;
END $$;
--> statement-breakpoint

ALTER FUNCTION api.create_custom_role(text, text, text) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION api.update_custom_role(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION api.delete_custom_role(uuid) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION api.assign_custom_role(text, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_custom_role(text, text, text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_custom_role(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_custom_role(uuid) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.assign_custom_role(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.create_custom_role(text, text, text) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.update_custom_role(uuid, text, text) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_custom_role(uuid) TO authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.assign_custom_role(text, uuid) TO authenticated;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('custom_role.created'), ('custom_role.updated'), ('custom_role.deleted'), ('member.custom_role_changed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('custom_role.created'), ('custom_role.updated'), ('custom_role.deleted'), ('member.custom_role_changed')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_custom_role', '{"operation":"create_custom_role","rpc":"create_custom_role","label":"Make a custom role","description":"Makes a role that starts from a built-in one (`admin`, `steward`, `member`, `scientist`, `analyst`, `reviewer` or `viewer`). Set what it can open and do with `set_settings_access` under the role `custom:<id>`. Needs a workspace admin. Returns the role. Sends `custom_role.created`.","arguments":[{"name":"p_name","type":"text","required":true,"nullable":false},{"name":"p_base_role","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false}]}'),
  ('update_custom_role', '{"operation":"update_custom_role","rpc":"update_custom_role","label":"Change a custom role","description":"Gives a custom role a new name or description. What it can do stays. Needs a workspace admin. Returns the role. Sends `custom_role.updated`.","arguments":[{"name":"p_role_id","type":"uuid","required":true,"nullable":false},{"name":"p_name","type":"text","required":false,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false}]}'),
  ('delete_custom_role', '{"operation":"delete_custom_role","rpc":"delete_custom_role","label":"Delete a custom role","description":"Deletes a custom role and what was set for it. Refused while anyone still holds it. Needs a workspace admin. Sends `custom_role.deleted`.","arguments":[{"name":"p_role_id","type":"uuid","required":true,"nullable":false}]}'),
  ('assign_custom_role', '{"operation":"assign_custom_role","rpc":"assign_custom_role","label":"Give someone a custom role","description":"Gives a member a custom role; their built-in role becomes the role it starts from. Leave the role out to take the custom role away and keep the built-in one. Needs a workspace admin. Returns the membership. Sends `member.custom_role_changed`.","arguments":[{"name":"p_user_id","type":"text","required":true,"nullable":false},{"name":"p_custom_role_id","type":"uuid","required":false,"nullable":false}]}')
  ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
