-- Adding, changing and deleting the rows typed into a sheet, one call each, so
-- a lab can set what agents may do about deletes apart from edits. Both run
-- through mutate_sheet_instance_local_state, which checks access and logs the
-- values before and after.
CREATE FUNCTION api.save_sheet_rows(p_instance_id uuid, p_expected_revision bigint, p_cells jsonb, p_retry_token uuid DEFAULT NULL)
 RETURNS api.sheet_instances
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF jsonb_typeof(p_cells) IS DISTINCT FROM 'array' OR jsonb_array_length(p_cells) = 0 THEN
    RAISE EXCEPTION 'give at least one cell to save' USING ERRCODE = '22023';
  END IF;
  RETURN api.mutate_sheet_instance_local_state(
    p_instance_id, p_expected_revision, coalesce(p_retry_token, gen_random_uuid()), '[]'::jsonb,
    (SELECT jsonb_agg(jsonb_build_object('kind', 'local', 'rowKey', row_key) ORDER BY row_key)
       FROM (SELECT DISTINCT cell->>'rowKey' AS row_key FROM jsonb_array_elements(p_cells) cell) named),
    p_cells);
END $function$;
--> statement-breakpoint
CREATE FUNCTION api.delete_sheet_rows(p_instance_id uuid, p_expected_revision bigint, p_row_keys uuid[], p_retry_token uuid DEFAULT NULL)
 RETURNS api.sheet_instances
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(cardinality(p_row_keys), 0) = 0 THEN
    RAISE EXCEPTION 'name at least one row to delete' USING ERRCODE = '22023';
  END IF;
  RETURN api.mutate_sheet_instance_local_state(
    p_instance_id, p_expected_revision, coalesce(p_retry_token, gen_random_uuid()), '[]'::jsonb,
    (SELECT jsonb_agg(jsonb_build_object('kind', 'local', 'rowKey', row_key, 'remove', true) ORDER BY row_key)
       FROM (SELECT DISTINCT unnest(p_row_keys) AS row_key) named),
    '[]'::jsonb);
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.save_sheet_rows(uuid, bigint, jsonb, uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.save_sheet_rows(uuid, bigint, jsonb, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.save_sheet_rows(uuid, bigint, jsonb, uuid) TO authenticated, api_client;
--> statement-breakpoint
ALTER FUNCTION api.delete_sheet_rows(uuid, bigint, uuid[], uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.delete_sheet_rows(uuid, bigint, uuid[], uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.delete_sheet_rows(uuid, bigint, uuid[], uuid) TO authenticated, api_client;
--> statement-breakpoint
-- The deleted values stay in the sheet's history, so an agent may ask for it.
INSERT INTO internal.agent_allowed_deletes (action_key) VALUES ('delete_sheet_rows')
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('save_sheet_rows', '{"operation":"save_sheet_rows","rpc":"save_sheet_rows","label":"Add or change rows in a sheet","description":"Writes values into the rows typed into a sheet. A `rowKey` the sheet does not have yet adds a row. At most 200 rows and 1000 cells in one call. Rows that come from a dataset are changed in the dataset. Returns the sheet.","arguments":[{"name":"p_instance_id","type":"uuid","required":true,"nullable":false},{"name":"p_expected_revision","type":"bigint","required":true,"nullable":false},{"name":"p_cells","type":"jsonb","required":true,"nullable":false},{"name":"p_retry_token","type":"uuid","required":false,"nullable":true}]}'::jsonb),
  ('delete_sheet_rows', '{"operation":"delete_sheet_rows","rpc":"delete_sheet_rows","label":"Delete rows from a sheet","description":"Deletes rows typed into a sheet, with their values. At most 200 rows in one call. `sheet_cell_history` keeps the values they held. Rows that come from a dataset cannot be deleted here. Returns the sheet.","arguments":[{"name":"p_instance_id","type":"uuid","required":true,"nullable":false},{"name":"p_expected_revision","type":"bigint","required":true,"nullable":false},{"name":"p_row_keys","type":"uuid[]","required":true,"nullable":false},{"name":"p_retry_token","type":"uuid","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
NOTIFY pgrst, 'reload schema';
