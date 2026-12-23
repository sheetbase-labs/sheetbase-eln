-- Open tables, second pass: live copies of datasets, readable names that keep
-- the old ones working, and Iceberg metadata beside DuckLake.
ALTER TABLE api.lake_tables
  ADD COLUMN format integer NOT NULL DEFAULT 1,
  ADD COLUMN storage_dir text,
  ADD COLUMN aliases text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN iceberg_metadata text,
  ADD COLUMN iceberg_error text;
--> statement-breakpoint

ALTER TABLE api.lake_tables DROP CONSTRAINT chk_lake_tables_source_kind;
--> statement-breakpoint
ALTER TABLE api.lake_tables ADD CONSTRAINT chk_lake_tables_source_kind
  CHECK (source_kind IN ('model_view', 'dataset', 'dataset_live'));
--> statement-breakpoint

-- A step names the table it reads; after a rename the old name still finds it,
-- and the files are read from the folder the table was made in.
CREATE OR REPLACE FUNCTION internal.pipeline_lake_table(p_workspace_id uuid, p_table_name text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_settings jsonb;
  v_table api.lake_tables;
  v_files jsonb;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id
     OR api.current_user_id() IS NULL
     OR NOT api.has_data_access(p_workspace_id) THEN
    RAISE EXCEPTION 'lakehouse SQL needs a person with data access' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(integration_settings, '{}'::jsonb) INTO v_settings
    FROM api.workspace_settings WHERE workspace_id = p_workspace_id;
  v_settings := coalesce(v_settings, '{}'::jsonb);
  IF NOT coalesce((v_settings->'lake'->>'enabled')::boolean, false) THEN
    RAISE EXCEPTION 'open tables are off' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce((v_settings->'pipelines'->>'lakehouseSql')::boolean, false) THEN
    RAISE EXCEPTION 'lakehouse SQL is off' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_table FROM api.lake_tables t
   WHERE t.workspace_id = p_workspace_id
     AND (t.table_name = p_table_name OR p_table_name = ANY (t.aliases))
     AND t.status = 'ready'
   ORDER BY (t.table_name = p_table_name) DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no open table called %', p_table_name USING ERRCODE = 'P0002';
  END IF;
  EXECUTE format(
    'SELECT coalesce(jsonb_agg(jsonb_build_object(''path'', f.path, ''rows'', f.record_count) ORDER BY f.file_order), ''[]''::jsonb)
       FROM %I.ducklake_data_file f
      WHERE f.table_id = $1 AND f.end_snapshot IS NULL',
    internal.lake_schema_name(p_workspace_id))
    INTO v_files USING v_table.ducklake_table_id;
  RETURN jsonb_build_object(
    'tableName', v_table.table_name,
    'dir', coalesce(v_table.storage_dir, v_table.table_name),
    'snapshotId', v_table.snapshot_id,
    'rowCount', v_table.row_count,
    'columns', v_table.columns,
    'files', v_files);
END $$;
--> statement-breakpoint

-- What the Iceberg catalogue lists: only after a login has been checked. Each
-- table with the address of its current metadata file.
CREATE FUNCTION internal.lake_iceberg_tables(p_workspace_id uuid)
    RETURNS TABLE(table_name text, dir text, metadata text, aliases text[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT t.table_name, coalesce(t.storage_dir, t.table_name), t.iceberg_metadata, t.aliases
    FROM api.lake_tables t
   WHERE t.workspace_id = p_workspace_id AND t.status = 'ready' AND t.iceberg_metadata IS NOT NULL
   ORDER BY t.table_name
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lake_iceberg_tables(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lake_iceberg_tables(uuid) FROM PUBLIC;
