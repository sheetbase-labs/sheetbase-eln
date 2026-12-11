-- The public contract, the SDKs and the agent catalogue name the arguments of the
-- three storage-location functions `p_parent_location_id` (optional, left out for
-- a site) and `p_location_id`. The functions took `p_parent_id` (no default) and
-- `p_id`, so every call by name failed: PostgREST found no function with those
-- argument names. Same bodies, arguments named as the contract says. The
-- assistant card and the database tests are updated with this change.
DROP FUNCTION api.create_storage_location(uuid, text, uuid, text, text, text, numeric, numeric);
--> statement-breakpoint
CREATE FUNCTION api.create_storage_location(
  p_workspace_id uuid,
  p_level text,
  p_name text,
  p_parent_location_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_unit_type text DEFAULT NULL,
  p_temperature_min_c numeric DEFAULT NULL,
  p_temperature_max_c numeric DEFAULT NULL
) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_id uuid;
  v_position integer;
BEGIN
  IF p_level NOT IN ('site', 'room', 'unit', 'shelf', 'rack') THEN
    RAISE EXCEPTION 'a location is a site, room, unit, shelf or rack (boxes are made with create_storage_box)'
      USING ERRCODE = '22023';
  END IF;
  IF p_level <> 'site' AND p_parent_location_id IS NULL THEN
    RAISE EXCEPTION 'a % goes inside another location', p_level USING ERRCODE = '22023';
  END IF;
  IF p_level IN ('site', 'room', 'unit') AND v_code IS NULL THEN
    RAISE EXCEPTION 'a % needs a short code', p_level USING ERRCODE = '22023';
  END IF;

  IF p_level = 'site' THEN
    INSERT INTO api.storage_sites (workspace_id, name, code, temperature_min_c, temperature_max_c)
      VALUES (p_workspace_id, v_name, v_code, p_temperature_min_c, p_temperature_max_c)
      RETURNING id INTO v_id;
  ELSIF p_level = 'room' THEN
    INSERT INTO api.storage_rooms (workspace_id, site_id, name, code, temperature_min_c, temperature_max_c)
      VALUES (p_workspace_id, p_parent_location_id, v_name, v_code, p_temperature_min_c, p_temperature_max_c)
      RETURNING id INTO v_id;
  ELSIF p_level = 'unit' THEN
    INSERT INTO api.storage_units (workspace_id, room_id, name, code, unit_type, temperature_min_c, temperature_max_c)
      VALUES (p_workspace_id, p_parent_location_id, v_name, v_code, coalesce(p_unit_type, 'freezer'),
              p_temperature_min_c, p_temperature_max_c)
      RETURNING id INTO v_id;
  ELSIF p_level = 'shelf' THEN
    SELECT coalesce(max(position), 0) + 1 INTO v_position FROM api.storage_shelves WHERE unit_id = p_parent_location_id;
    INSERT INTO api.storage_shelves (workspace_id, unit_id, name, position)
      VALUES (p_workspace_id, p_parent_location_id, v_name, v_position)
      RETURNING id INTO v_id;
  ELSE
    SELECT coalesce(max(position), 0) + 1 INTO v_position FROM api.storage_racks WHERE shelf_id = p_parent_location_id;
    INSERT INTO api.storage_racks (workspace_id, shelf_id, name, position)
      VALUES (p_workspace_id, p_parent_location_id, v_name, v_position)
      RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'level', p_level, 'name', v_name, 'code', v_code);
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.create_storage_location(uuid, text, text, uuid, text, text, numeric, numeric) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_storage_location(uuid, text, text, uuid, text, text, numeric, numeric) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.create_storage_location(uuid, text, text, uuid, text, text, numeric, numeric) TO authenticated;
--> statement-breakpoint
DROP FUNCTION api.update_storage_location(text, uuid, text, text, text, numeric, numeric);
--> statement-breakpoint
CREATE FUNCTION api.update_storage_location(
  p_level text,
  p_location_id uuid,
  p_name text DEFAULT NULL,
  p_code text DEFAULT NULL,
  p_unit_type text DEFAULT NULL,
  p_temperature_min_c numeric DEFAULT NULL,
  p_temperature_max_c numeric DEFAULT NULL
) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_count integer;
BEGIN
  IF p_level = 'site' THEN
    UPDATE api.storage_sites SET name = coalesce(v_name, name), code = coalesce(v_code, code),
           temperature_min_c = coalesce(p_temperature_min_c, temperature_min_c),
           temperature_max_c = coalesce(p_temperature_max_c, temperature_max_c), updated_at = now()
     WHERE id = p_location_id;
  ELSIF p_level = 'room' THEN
    UPDATE api.storage_rooms SET name = coalesce(v_name, name), code = coalesce(v_code, code),
           temperature_min_c = coalesce(p_temperature_min_c, temperature_min_c),
           temperature_max_c = coalesce(p_temperature_max_c, temperature_max_c), updated_at = now()
     WHERE id = p_location_id;
  ELSIF p_level = 'unit' THEN
    UPDATE api.storage_units SET name = coalesce(v_name, name), code = coalesce(v_code, code),
           unit_type = coalesce(p_unit_type, unit_type),
           temperature_min_c = coalesce(p_temperature_min_c, temperature_min_c),
           temperature_max_c = coalesce(p_temperature_max_c, temperature_max_c), updated_at = now()
     WHERE id = p_location_id;
  ELSIF p_level = 'shelf' THEN
    UPDATE api.storage_shelves SET name = coalesce(v_name, name), updated_at = now() WHERE id = p_location_id;
  ELSIF p_level = 'rack' THEN
    UPDATE api.storage_racks SET name = coalesce(v_name, name), updated_at = now() WHERE id = p_location_id;
  ELSIF p_level = 'box' THEN
    UPDATE api.storage_boxes SET name = coalesce(v_name, name), code = coalesce(v_code, code), updated_at = now()
     WHERE id = p_location_id;
  ELSE
    RAISE EXCEPTION 'a location is a site, room, unit, shelf, rack or box' USING ERRCODE = '22023';
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'location not found, or you cannot change it' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('id', p_location_id, 'level', p_level);
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.update_storage_location(text, uuid, text, text, text, numeric, numeric) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_storage_location(text, uuid, text, text, text, numeric, numeric) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.update_storage_location(text, uuid, text, text, text, numeric, numeric) TO authenticated;
--> statement-breakpoint
DROP FUNCTION api.set_storage_location_archived(text, uuid, boolean);
--> statement-breakpoint
CREATE FUNCTION api.set_storage_location_archived(p_level text, p_location_id uuid, p_archived boolean) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_at timestamptz := CASE WHEN p_archived THEN now() ELSE NULL END;
  v_count integer;
BEGIN
  IF p_level = 'site' THEN UPDATE api.storage_sites SET archived_at = v_at WHERE id = p_location_id;
  ELSIF p_level = 'room' THEN UPDATE api.storage_rooms SET archived_at = v_at WHERE id = p_location_id;
  ELSIF p_level = 'unit' THEN UPDATE api.storage_units SET archived_at = v_at WHERE id = p_location_id;
  ELSIF p_level = 'shelf' THEN UPDATE api.storage_shelves SET archived_at = v_at WHERE id = p_location_id;
  ELSIF p_level = 'rack' THEN UPDATE api.storage_racks SET archived_at = v_at WHERE id = p_location_id;
  ELSIF p_level = 'box' THEN UPDATE api.storage_boxes SET archived_at = v_at WHERE id = p_location_id;
  ELSE
    RAISE EXCEPTION 'a location is a site, room, unit, shelf, rack or box' USING ERRCODE = '22023';
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'location not found, or you cannot change it' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('id', p_location_id, 'level', p_level, 'archived', p_archived);
END;
$$;
--> statement-breakpoint
ALTER FUNCTION api.set_storage_location_archived(text, uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_storage_location_archived(text, uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.set_storage_location_archived(text, uuid, boolean) TO authenticated;
