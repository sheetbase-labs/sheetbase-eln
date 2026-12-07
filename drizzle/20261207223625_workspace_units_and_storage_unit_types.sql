-- A lab can add its own units and its own kinds of storage unit.
--
-- 1. `workspace_units`: a unit the built-in table doesn't have (a vial, a
--    plate, a "cell pellet"). It sits in a kind (an existing dimension such as
--    mass, or a new one) with a factor to that kind's base, and is resolved
--    after the built-in table, so a workspace can't redefine `mg`.
-- 2. `storage_unit_types`: a kind of storage unit beyond the seven built-in
--    ones (a "−150 °C vapour tank"). The fixed CHECK on `storage_units` becomes
--    a trigger that accepts the built-ins and the workspace's own kinds.
-- 3. Six calls, for people who may edit the schema, each telling the change feed.

CREATE TABLE api.workspace_units (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    symbol text NOT NULL,
    aliases text[] DEFAULT '{}'::text[] NOT NULL,
    dimension text NOT NULL,
    factor numeric NOT NULL,
    divisor numeric DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_workspace_units_symbol CHECK (length(btrim(symbol)) BETWEEN 1 AND 40),
    CONSTRAINT chk_workspace_units_dimension CHECK (length(btrim(dimension)) BETWEEN 1 AND 60),
    CONSTRAINT chk_workspace_units_scale CHECK (factor > 0 AND divisor > 0),
    CONSTRAINT uq_workspace_units_symbol UNIQUE (workspace_id, symbol)
);
--> statement-breakpoint
ALTER TABLE api.workspace_units OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.workspace_units IS 'Units a workspace added to the built-in lab units. Resolved after the built-in table.';
--> statement-breakpoint
ALTER TABLE api.workspace_units ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workspace_units_select ON api.workspace_units FOR SELECT TO authenticated
    USING (api.storage_member_using(workspace_id));
--> statement-breakpoint
CREATE POLICY workspace_units_select_api_client ON api.workspace_units FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.workspace_units TO authenticated, api_client;
--> statement-breakpoint

CREATE TABLE api.storage_unit_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    key text NOT NULL,
    label text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_storage_unit_types_key CHECK (key ~ '^[a-z][a-z0-9_-]{0,39}$'),
    CONSTRAINT chk_storage_unit_types_label CHECK (length(btrim(label)) BETWEEN 1 AND 80),
    CONSTRAINT uq_storage_unit_types_key UNIQUE (workspace_id, key)
);
--> statement-breakpoint
ALTER TABLE api.storage_unit_types OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.storage_unit_types IS 'Kinds of storage unit a workspace added to the built-in seven (freezer, fridge, cryo, incubator, ambient, dewar, cabinet).';
--> statement-breakpoint
ALTER TABLE api.storage_unit_types ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY storage_unit_types_select ON api.storage_unit_types FOR SELECT TO authenticated
    USING (api.storage_member_using(workspace_id));
--> statement-breakpoint
CREATE POLICY storage_unit_types_select_api_client ON api.storage_unit_types FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.storage_unit_types TO authenticated, api_client;
--> statement-breakpoint

-- A storage unit's type is a built-in one or one the workspace added.
ALTER TABLE api.storage_units DROP CONSTRAINT chk_storage_units_type;
--> statement-breakpoint
CREATE FUNCTION internal.enforce_storage_unit_type() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF NEW.unit_type = ANY (ARRAY['freezer', 'fridge', 'cryo', 'incubator', 'ambient', 'dewar', 'cabinet'])
     OR EXISTS (SELECT 1 FROM api.storage_unit_types t
                 WHERE t.workspace_id = NEW.workspace_id AND t.key = NEW.unit_type) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'unknown storage unit type: %', NEW.unit_type USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.enforce_storage_unit_type() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.enforce_storage_unit_type() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER storage_units_type BEFORE INSERT OR UPDATE OF unit_type ON api.storage_units
  FOR EACH ROW EXECUTE FUNCTION internal.enforce_storage_unit_type();
--> statement-breakpoint

-- Units resolve against the built-in table, then the workspace's own.
CREATE OR REPLACE FUNCTION internal.lab_unit_resolve(p_unit text, OUT dimension text, OUT factor numeric, OUT divisor numeric, OUT pre_offset numeric, OUT exponent integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE normal text := internal.lab_unit_text(p_unit); scale text[]; base text;
BEGIN
  scale := regexp_match(normal, '^(?:×|x|\*)?\s*10\^(-?[0-9]{1,3})\s+(.+)$');
  IF scale IS NULL THEN exponent := 0; base := normal;
  ELSE exponent := scale[1]::integer; base := scale[2]; END IF;
  SELECT u.dimension, u.factor, u.divisor, u.pre_offset INTO dimension, factor, divisor, pre_offset
    FROM api.lab_units u WHERE u.symbol = base OR base = ANY (u.aliases) LIMIT 1;
  IF dimension IS NULL THEN
    SELECT w.dimension, w.factor, w.divisor, 0 INTO dimension, factor, divisor, pre_offset
      FROM api.workspace_units w
     WHERE w.workspace_id = api.current_workspace_id()
       AND (internal.lab_unit_text(w.symbol) = base OR base = ANY (SELECT internal.lab_unit_text(a) FROM unnest(w.aliases) a))
     LIMIT 1;
  END IF;
  IF dimension IS NULL THEN
    dimension := 'unit:' || base; factor := 1; divisor := 1; pre_offset := 0;
  END IF;
END $$;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('unit.created'), ('unit.updated'), ('unit.deleted'),
  ('storage_unit_type.created'), ('storage_unit_type.updated'), ('storage_unit_type.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('unit.created'), ('unit.updated'), ('unit.deleted'),
  ('storage_unit_type.created'), ('storage_unit_type.updated'), ('storage_unit_type.deleted')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

DO $$
DECLARE
  v_def text;
  v_name text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  FOREACH v_name IN ARRAY ARRAY['workspace_unit', 'storage_unit_type'] LOOP
    IF position(('''' || v_name || '''::text') IN v_def) = 0 THEN
      v_def := replace(v_def, '::text]', '::text, ''' || v_name || '''::text]');
    END IF;
  END LOOP;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- A unit's symbol and aliases may not collide with a built-in unit or another
-- of the workspace's units, so a typed unit always means one thing.
CREATE FUNCTION internal.workspace_unit_spellings_free(p_workspace_id uuid, p_except uuid, p_spellings text[]) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT s FROM unnest(p_spellings) s
   WHERE EXISTS (SELECT 1 FROM api.lab_units u
                  WHERE internal.lab_unit_text(u.symbol) = internal.lab_unit_text(s)
                     OR internal.lab_unit_text(s) IN (SELECT internal.lab_unit_text(a) FROM unnest(u.aliases) a))
      OR EXISTS (SELECT 1 FROM api.workspace_units w
                  WHERE w.workspace_id = p_workspace_id AND w.id IS DISTINCT FROM p_except
                    AND (internal.lab_unit_text(w.symbol) = internal.lab_unit_text(s)
                         OR internal.lab_unit_text(s) IN (SELECT internal.lab_unit_text(a) FROM unnest(w.aliases) a)))
   LIMIT 1
$$;
--> statement-breakpoint
ALTER FUNCTION internal.workspace_unit_spellings_free(uuid, uuid, text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.workspace_unit_spellings_free(uuid, uuid, text[]) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.create_workspace_unit(
    p_symbol text, p_dimension text, p_factor numeric, p_aliases text[] DEFAULT '{}'::text[], p_divisor numeric DEFAULT 1
) RETURNS api.workspace_units
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.workspace_units;
  v_aliases text[] := coalesce(p_aliases, '{}'::text[]);
  v_clash text;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_symbol IS NULL OR length(btrim(p_symbol)) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'a unit needs a symbol of up to 40 characters' USING ERRCODE = '22023';
  END IF;
  IF p_dimension IS NULL OR length(btrim(p_dimension)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'a unit needs a kind, such as mass or volume' USING ERRCODE = '22023';
  END IF;
  IF p_factor IS NULL OR p_factor <= 0 OR p_divisor IS NULL OR p_divisor <= 0 THEN
    RAISE EXCEPTION 'the factor must be more than zero' USING ERRCODE = '22023';
  END IF;
  v_clash := internal.workspace_unit_spellings_free(v_ws, NULL, btrim(p_symbol) || v_aliases);
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION '% is already a unit', v_clash USING ERRCODE = '23505';
  END IF;
  INSERT INTO api.workspace_units (workspace_id, symbol, aliases, dimension, factor, divisor)
  VALUES (v_ws, btrim(p_symbol), v_aliases, btrim(p_dimension), p_factor, p_divisor)
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'workspace_unit', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.update_workspace_unit(
    p_unit_id uuid, p_symbol text DEFAULT NULL, p_dimension text DEFAULT NULL, p_factor numeric DEFAULT NULL,
    p_aliases text[] DEFAULT NULL, p_divisor numeric DEFAULT NULL
) RETURNS api.workspace_units
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.workspace_units;
  v_symbol text;
  v_aliases text[];
  v_clash text;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_row FROM api.workspace_units WHERE id = p_unit_id AND workspace_id = v_ws FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'unit not found' USING ERRCODE = 'P0002';
  END IF;
  v_symbol := coalesce(nullif(btrim(p_symbol), ''), v_row.symbol);
  v_aliases := coalesce(p_aliases, v_row.aliases);
  IF p_factor IS NOT NULL AND p_factor <= 0 OR p_divisor IS NOT NULL AND p_divisor <= 0 THEN
    RAISE EXCEPTION 'the factor must be more than zero' USING ERRCODE = '22023';
  END IF;
  v_clash := internal.workspace_unit_spellings_free(v_ws, v_row.id, v_symbol || v_aliases);
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION '% is already a unit', v_clash USING ERRCODE = '23505';
  END IF;
  UPDATE api.workspace_units
     SET symbol = v_symbol, aliases = v_aliases,
         dimension = coalesce(nullif(btrim(p_dimension), ''), dimension),
         factor = coalesce(p_factor, factor), divisor = coalesce(p_divisor, divisor), updated_at = now()
   WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'workspace_unit', v_row.id, 'update', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.delete_workspace_unit(p_unit_id uuid) RETURNS api.workspace_units
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.workspace_units;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  DELETE FROM api.workspace_units WHERE id = p_unit_id AND workspace_id = v_ws RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'unit not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'workspace_unit', v_row.id, 'delete', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_workspace_unit(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_workspace_unit(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.delete_workspace_unit(uuid) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.create_storage_unit_type(p_key text, p_label text) RETURNS api.storage_unit_types
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.storage_unit_types;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_-]{0,39}$' THEN
    RAISE EXCEPTION 'a type key is lower-case letters, digits, - and _, starting with a letter' USING ERRCODE = '22023';
  END IF;
  IF p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'a type needs a name' USING ERRCODE = '22023';
  END IF;
  IF p_key = ANY (ARRAY['freezer', 'fridge', 'cryo', 'incubator', 'ambient', 'dewar', 'cabinet']) THEN
    RAISE EXCEPTION '% is already a built-in type', p_key USING ERRCODE = '23505';
  END IF;
  INSERT INTO api.storage_unit_types (workspace_id, key, label) VALUES (v_ws, p_key, btrim(p_label))
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'storage_unit_type', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.create_storage_unit_type(text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_storage_unit_type(text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_storage_unit_type(text, text) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.rename_storage_unit_type(p_type_id uuid, p_label text) RETURNS api.storage_unit_types
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.storage_unit_types;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'a type needs a name' USING ERRCODE = '22023';
  END IF;
  UPDATE api.storage_unit_types SET label = btrim(p_label), updated_at = now()
   WHERE id = p_type_id AND workspace_id = v_ws RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'storage unit type not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'storage_unit_type', v_row.id, 'update', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.rename_storage_unit_type(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.rename_storage_unit_type(uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.rename_storage_unit_type(uuid, text) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.delete_storage_unit_type(p_type_id uuid) RETURNS api.storage_unit_types
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.storage_unit_types;
  v_used integer;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_row FROM api.storage_unit_types WHERE id = p_type_id AND workspace_id = v_ws FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'storage unit type not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT count(*) INTO v_used FROM api.storage_units WHERE workspace_id = v_ws AND unit_type = v_row.key;
  IF v_used > 0 THEN
    RAISE EXCEPTION '% storage units use this type', v_used USING ERRCODE = '23503';
  END IF;
  DELETE FROM api.storage_unit_types WHERE id = v_row.id;
  PERFORM internal.emit_change_event(v_ws, 'storage_unit_type', v_row.id, 'delete', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.delete_storage_unit_type(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_storage_unit_type(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.delete_storage_unit_type(uuid) TO authenticated;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_workspace_unit', '{"operation":"create_workspace_unit","rpc":"create_workspace_unit","label":"Add a unit","description":"Adds a unit the built-in table lacks, such as a `vial` or a `plate`. It belongs to a kind (`p_dimension`: an existing one such as `mass`, or a new one) and converts to that kind’s base as `value * p_factor / p_divisor`. Its symbol and aliases can’t be a built-in unit or another of yours. Values typed in it then convert like any other unit. Needs to edit the schema. Returns the unit. Sends `unit.created`.","arguments":[{"name":"p_symbol","type":"text","required":true,"nullable":false},{"name":"p_dimension","type":"text","required":true,"nullable":false},{"name":"p_factor","type":"numeric","required":true,"nullable":false},{"name":"p_aliases","type":"text[]","required":false,"nullable":false},{"name":"p_divisor","type":"numeric","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_workspace_unit', '{"operation":"update_workspace_unit","rpc":"update_workspace_unit","label":"Change a unit","description":"Changes the symbol, aliases, kind or factor of a unit you added. Leave out what stays. Values already stored keep their number and unit text; they convert by the new factor. Needs to edit the schema. Returns the unit. Sends `unit.updated`.","arguments":[{"name":"p_unit_id","type":"uuid","required":true,"nullable":false},{"name":"p_symbol","type":"text","required":false,"nullable":false},{"name":"p_dimension","type":"text","required":false,"nullable":false},{"name":"p_factor","type":"numeric","required":false,"nullable":false},{"name":"p_aliases","type":"text[]","required":false,"nullable":false},{"name":"p_divisor","type":"numeric","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_workspace_unit', '{"operation":"delete_workspace_unit","rpc":"delete_workspace_unit","label":"Delete a unit","description":"Deletes a unit you added. Values already stored in it keep their text and stop converting. Built-in units can’t be deleted. Needs to edit the schema. Returns the unit. Sends `unit.deleted`.","arguments":[{"name":"p_unit_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_storage_unit_type', '{"operation":"create_storage_unit_type","rpc":"create_storage_unit_type","label":"Add a storage unit type","description":"Adds a kind of storage unit beyond the built-in freezer, fridge, cryo, incubator, ambient, dewar and cabinet, such as a vapour tank. `p_key` is what a storage unit’s `unit_type` holds. Needs to edit the schema. Returns the type. Sends `storage_unit_type.created`.","arguments":[{"name":"p_key","type":"text","required":true,"nullable":false},{"name":"p_label","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('rename_storage_unit_type', '{"operation":"rename_storage_unit_type","rpc":"rename_storage_unit_type","label":"Rename a storage unit type","description":"Changes the name people see for a kind of storage unit you added. The key stays, so storage units keep their type. Needs to edit the schema. Returns the type. Sends `storage_unit_type.updated`.","arguments":[{"name":"p_type_id","type":"uuid","required":true,"nullable":false},{"name":"p_label","type":"text","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('delete_storage_unit_type', '{"operation":"delete_storage_unit_type","rpc":"delete_storage_unit_type","label":"Delete a storage unit type","description":"Deletes a kind of storage unit you added. Refused while any storage unit still has that type. Built-in types can’t be deleted. Needs to edit the schema. Returns the type. Sends `storage_unit_type.deleted`.","arguments":[{"name":"p_type_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
