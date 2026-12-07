-- An instrument's details can be edited after it is added: name, type, make,
-- model, serial number, place and owner. Until now only the connection and the
-- booking rules could change, so a typo in a serial number meant retiring the
-- instrument and adding it again.
--
-- `update_instrument`: NULL keeps a field, an empty string clears one that can
-- be empty (make, model, serial, place, owner). The name cannot be empty. A
-- serial number must still be unique in the workspace. Needs permission to
-- manage instruments, like adding one.
--
-- `instrument.updated` now also fires for a change of type, make, model or
-- serial number, not only name, place and qualified-for.
CREATE FUNCTION api.update_instrument(
    p_instrument_id uuid, p_name text DEFAULT NULL, p_instrument_type text DEFAULT NULL,
    p_vendor text DEFAULT NULL, p_model text DEFAULT NULL, p_serial_number text DEFAULT NULL,
    p_location text DEFAULT NULL, p_owner_id text DEFAULT NULL)
RETURNS api.instruments
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.instruments;
  v_serial text;
BEGIN
  SELECT * INTO v FROM api.instruments WHERE id = p_instrument_id FOR UPDATE;
  IF v.id IS NULL
     OR api.current_workspace_id() IS DISTINCT FROM v.workspace_id
     OR NOT api.has_capability(v.workspace_id, 'instrument.manage')
     OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'instrument denied' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NOT NULL AND length(btrim(p_name)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid instrument name' USING ERRCODE = 'SB034';
  END IF;
  IF p_instrument_type IS NOT NULL
     AND p_instrument_type NOT IN ('qpcr', 'sequencer', 'spectrophotometer', 'other') THEN
    RAISE EXCEPTION 'invalid instrument type' USING ERRCODE = 'SB035';
  END IF;
  IF p_location IS NOT NULL AND length(btrim(p_location)) > 200 THEN
    RAISE EXCEPTION 'invalid location' USING ERRCODE = 'SB034';
  END IF;
  IF p_serial_number IS NOT NULL THEN
    v_serial := nullif(btrim(p_serial_number), '');
    IF v_serial IS NOT NULL AND EXISTS (
      SELECT 1 FROM api.instruments i
       WHERE i.workspace_id = v.workspace_id AND i.serial_number = v_serial AND i.id <> v.id) THEN
      RAISE EXCEPTION 'serial already registered' USING ERRCODE = '23505';
    END IF;
  END IF;
  UPDATE api.instruments
     SET name = coalesce(nullif(btrim(coalesce(p_name, '')), ''), name),
         instrument_type = coalesce(p_instrument_type, instrument_type),
         vendor = CASE WHEN p_vendor IS NULL THEN vendor ELSE nullif(btrim(p_vendor), '') END,
         model = CASE WHEN p_model IS NULL THEN model ELSE nullif(btrim(p_model), '') END,
         serial_number = CASE WHEN p_serial_number IS NULL THEN serial_number ELSE v_serial END,
         location = CASE WHEN p_location IS NULL THEN location ELSE nullif(btrim(p_location), '') END,
         owner_id = CASE WHEN p_owner_id IS NULL THEN owner_id ELSE nullif(btrim(p_owner_id), '') END,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v.id
  RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_instrument(uuid, text, text, text, text, text, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_instrument(uuid, text, text, text, text, text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_instrument(uuid, text, text, text, text, text, text, text) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.instrument_change_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_changes jsonb := '{}'::jsonb;
  v_from text;
  v_to text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM internal.emit_change_event(NEW.workspace_id, 'instrument', NEW.id, 'create', NULL, NULL,
      jsonb_build_object('name', NEW.name, 'location', NEW.location,
        'qualifiedFor', NEW.qualified_for));
    RETURN NULL;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM internal.emit_change_event(OLD.workspace_id, 'instrument', OLD.id, 'delete', NULL, NULL,
      jsonb_build_object('name', OLD.name, 'location', OLD.location));
    RETURN NULL;
  END IF;

  -- Only the fields the board tracks; an untouched update is not history.
  FOREACH v_from IN ARRAY ARRAY['name', 'location', 'qualified_for', 'instrument_type', 'vendor', 'model', 'serial_number'] LOOP
    v_to := to_jsonb(NEW)->>v_from;
    IF v_to IS DISTINCT FROM (to_jsonb(OLD)->>v_from) THEN
      v_changes := v_changes || jsonb_build_object(v_from,
        jsonb_build_object('from', to_jsonb(OLD)->>v_from, 'to', v_to,
          'label', CASE v_from
            WHEN 'name' THEN 'Name'
            WHEN 'location' THEN 'Location'
            WHEN 'instrument_type' THEN 'Type'
            WHEN 'vendor' THEN 'Make'
            WHEN 'model' THEN 'Model'
            WHEN 'serial_number' THEN 'Serial number'
            ELSE 'Qualified for' END));
    END IF;
  END LOOP;
  IF v_changes = '{}'::jsonb THEN
    RETURN NULL;
  END IF;
  PERFORM internal.emit_change_event(NEW.workspace_id, 'instrument', NEW.id, 'update', NULL, NULL,
    jsonb_build_object('effect', 'renamed_or_moved', 'changes', v_changes));
  RETURN NULL;
END $$;
