-- A chart can plot a notebook sheet's own data. Its dataset reference then
-- names a sheet instance (sourceKind 'sheet'), which must be an active sheet in
-- the same workspace as the notebook, instead of an active dataset.
DO $$
DECLARE
  v_def text;
  v_old text := E'IF cds.id IS NULL OR cds.lifecycle<>''active''\n           OR cds.workspace_id<>owner.workspace_id THEN';
  v_new text := E'IF (citem->>''sourceKind'' IS DISTINCT FROM ''sheet''\n           AND (cds.id IS NULL OR cds.lifecycle<>''active''\n             OR cds.workspace_id<>owner.workspace_id))\n           OR (citem->>''sourceKind'' = ''sheet''\n             AND NOT EXISTS (SELECT 1 FROM api.sheet_instances s\n               WHERE s.id=(citem->>''datasetId'')::uuid\n                 AND s.lifecycle=''active''\n                 AND s.workspace_id=owner.workspace_id)) THEN';
BEGIN
  SELECT pg_get_functiondef('api.validate_scientific_block()'::regprocedure) INTO v_def;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for api.validate_scientific_block';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END $$;
