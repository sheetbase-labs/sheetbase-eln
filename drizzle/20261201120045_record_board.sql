-- The board of a kind of record: one column per status of its workflow, in
-- category order, each with how many records stand there and the newest few.
--
-- It runs as the caller, so row security decides which records a person (or a
-- token) sees; the counts are of the records they can read.

CREATE FUNCTION api.record_board(p_kind text, p_project_id uuid DEFAULT NULL, p_limit integer DEFAULT 25) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_workspace uuid := api.current_workspace_id();
  v_workflow jsonb;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
BEGIN
  IF v_workspace IS NULL THEN
    RAISE EXCEPTION 'no active workspace' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_kind, '')), '') IS NULL THEN
    RAISE EXCEPTION 'a record kind is required' USING ERRCODE = '22023';
  END IF;
  IF NOT internal.record_kind_has_workflow(p_kind) THEN
    RAISE EXCEPTION '% records keep their own states and have no workflow', p_kind USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM api.model_kinds m WHERE m.record_kind = p_kind)
     AND NOT EXISTS (SELECT 1 FROM api.record_models m WHERE m.workspace_id = v_workspace AND m.key = p_kind) THEN
    RAISE EXCEPTION 'unknown record kind %', p_kind USING ERRCODE = '22023';
  END IF;
  v_workflow := internal.resolve_record_workflow(v_workspace, p_kind);

  RETURN jsonb_build_object(
    'kind', p_kind,
    'source', v_workflow ->> 'source',
    'columns', (
      WITH ranked AS (
        SELECT r.id, r.identifier, r.title, r.status, r.project_id, r.metadata_version, r.updated_at, r.locked_at,
               row_number() OVER (PARTITION BY r.status ORDER BY r.updated_at DESC, r.id) AS n,
               count(*) OVER (PARTITION BY r.status) AS total
          FROM api.records r
         WHERE r.workspace_id = v_workspace
           AND r.kind = p_kind
           AND r.deleted_at IS NULL
           AND r.archived_at IS NULL
           AND (p_project_id IS NULL OR r.project_id = p_project_id)
      ), cols AS (
        SELECT s ->> 'key' AS key, s ->> 'label' AS label, s ->> 'category' AS category,
               (s ->> 'position')::integer AS position, s ->> 'setBy' AS set_by, true AS in_workflow
          FROM jsonb_array_elements(v_workflow -> 'statuses') s
        UNION ALL
        -- A record can hold a status the workflow no longer names; it keeps a
        -- column of its own so nothing on the board disappears.
        SELECT d.status, d.status, coalesce(internal.record_status_category(v_workspace, p_kind, d.status), 'active'),
               1000, NULL, false
          FROM (SELECT DISTINCT status FROM ranked) d
         WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_workflow -> 'statuses') s WHERE s ->> 'key' = d.status)
      )
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'key', c.key, 'label', c.label, 'category', c.category, 'position', c.position,
        'setBy', c.set_by, 'inWorkflow', c.in_workflow,
        'count', (SELECT coalesce(max(x.total), 0) FROM ranked x WHERE x.status = c.key),
        'records', (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', x.id, 'identifier', x.identifier, 'title', x.title, 'status', x.status,
            'projectId', x.project_id, 'metadataVersion', x.metadata_version,
            'updatedAt', x.updated_at, 'locked', x.locked_at IS NOT NULL) ORDER BY x.n), '[]'::jsonb)
          FROM ranked x WHERE x.status = c.key AND x.n <= v_limit)
      ) ORDER BY array_position(ARRAY['not_started', 'active', 'in_review', 'done', 'cancelled'], c.category), c.position, c.key), '[]'::jsonb)
      FROM cols c
    )
  );
END $$;
--> statement-breakpoint
ALTER FUNCTION api.record_board(text, uuid, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.record_board(text, uuid, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.record_board(text, uuid, integer) TO authenticated, api_client;

--> statement-breakpoint
-- The pipeline action must match the operation's generated definition exactly.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('record_board', '{"operation":"record_board","rpc":"record_board","label":"List records by status","description":"Lists the records of one kind as a board: every status of the workflow the kind follows, in category order (`not_started`, `active`, `in_review`, `done`, `cancelled`), each with its `key`, `label`, `category`, how many records stand there (`count`) and the most recently updated ones (`records`: `id`, `identifier`, `title`, `status`, `projectId`, `metadataVersion`, `updatedAt`, `locked`). A record whose status the workflow no longer names gets a column of its own with `inWorkflow: false`. Archived and deleted records are left out. Reads only the records the caller may see. Changes nothing; move a record with `move_record`.","arguments":[{"name":"p_kind","type":"text","required":true,"nullable":false},{"name":"p_project_id","type":"uuid","required":false,"nullable":true},{"name":"p_limit","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;

