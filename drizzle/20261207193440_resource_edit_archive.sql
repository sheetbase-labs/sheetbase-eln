-- Rooms, hoods, benches and other bookable things that are not instruments can
-- be renamed, moved, resized and put away. Until now the API could add one and
-- nothing else, so a wrong code or a closed room stayed on the calendar for good.
--
-- `update_calendar_resource`: NULL keeps a field; an empty location clears it.
-- Instruments are edited as instruments (their row follows the instrument).
-- `set_calendar_resource_archived`: an archived resource cannot be booked and
-- drops out of the pickers; its past bookings stay. Both need a workspace
-- writer, the same as adding one.
CREATE FUNCTION api.update_calendar_resource(
    p_resource_id uuid, p_name text DEFAULT NULL, p_code text DEFAULT NULL,
    p_resource_type text DEFAULT NULL, p_location text DEFAULT NULL,
    p_capacity integer DEFAULT NULL, p_timezone text DEFAULT NULL)
RETURNS api.calendar_resources
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.calendar_resources;
BEGIN
  SELECT * INTO v FROM api.calendar_resources WHERE id = p_resource_id FOR UPDATE;
  IF v.id IS NULL OR api.current_workspace_id() IS DISTINCT FROM v.workspace_id THEN
    RAISE EXCEPTION 'bookable item not found in the active workspace' USING ERRCODE = 'SB021';
  END IF;
  IF NOT api.is_workspace_writer(v.workspace_id) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'not a member of the target workspace' USING ERRCODE = '42501';
  END IF;
  IF v.resource_type = 'instrument' THEN
    RAISE EXCEPTION 'an instrument is edited on its own page' USING ERRCODE = '22023';
  END IF;
  IF p_name IS NOT NULL AND length(btrim(p_name)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid name' USING ERRCODE = 'SB034';
  END IF;
  IF p_code IS NOT NULL AND length(btrim(p_code)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid code' USING ERRCODE = 'SB034';
  END IF;
  IF p_resource_type IS NOT NULL AND p_resource_type NOT IN ('room', 'equipment') THEN
    RAISE EXCEPTION 'unsupported resource type: %', p_resource_type USING ERRCODE = 'SB005';
  END IF;
  IF p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'capacity must be at least 1' USING ERRCODE = 'SB005';
  END IF;
  IF p_timezone IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_timezone) THEN
    RAISE EXCEPTION 'unknown time zone' USING ERRCODE = '22023';
  END IF;
  IF p_code IS NOT NULL AND EXISTS (
    SELECT 1 FROM api.calendar_resources r
     WHERE r.workspace_id = v.workspace_id AND r.code = btrim(p_code) AND r.id <> v.id) THEN
    RAISE EXCEPTION 'that code is already used' USING ERRCODE = '23505';
  END IF;
  UPDATE api.calendar_resources
     SET name = coalesce(nullif(btrim(coalesce(p_name, '')), ''), name),
         code = coalesce(nullif(btrim(coalesce(p_code, '')), ''), code),
         resource_type = coalesce(p_resource_type, resource_type),
         location = CASE WHEN p_location IS NULL THEN location ELSE nullif(btrim(p_location), '') END,
         capacity = coalesce(p_capacity, capacity),
         timezone = coalesce(p_timezone, timezone),
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v.id
  RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_calendar_resource(uuid, text, text, text, text, integer, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_calendar_resource(uuid, text, text, text, text, integer, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_calendar_resource(uuid, text, text, text, text, integer, text) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION api.set_calendar_resource_archived(p_resource_id uuid, p_archived boolean)
RETURNS api.calendar_resources
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v api.calendar_resources;
BEGIN
  SELECT * INTO v FROM api.calendar_resources WHERE id = p_resource_id FOR UPDATE;
  IF v.id IS NULL OR api.current_workspace_id() IS DISTINCT FROM v.workspace_id THEN
    RAISE EXCEPTION 'bookable item not found in the active workspace' USING ERRCODE = 'SB021';
  END IF;
  IF NOT api.is_workspace_writer(v.workspace_id) OR NOT api.has_write_actor() THEN
    RAISE EXCEPTION 'not a member of the target workspace' USING ERRCODE = '42501';
  END IF;
  IF v.resource_type = 'instrument' THEN
    RAISE EXCEPTION 'an instrument is retired on its own page' USING ERRCODE = '22023';
  END IF;
  UPDATE api.calendar_resources
     SET status = CASE WHEN p_archived THEN 'inactive' ELSE 'active' END,
         updated_at = now(),
         updated_by_user_id = api.current_user_id()
   WHERE id = v.id
  RETURNING * INTO v;
  RETURN v;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_calendar_resource_archived(uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_calendar_resource_archived(uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_calendar_resource_archived(uuid, boolean) TO authenticated;
