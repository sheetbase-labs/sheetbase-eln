-- Notebooks (.eln) and data files in a lab move.
--
-- A move can also bring the lab's notebooks (.eln archives) and data files
-- (CSV, TSV or Excel, up to 3,000 rows each, as any data import). Each file is
-- one item, saved after every other kind so that what it links to is already
-- here. The file is stored first through the usual upload: a notebook as a
-- file in the project (`fileRecordId`), a data file as an import upload
-- (`importFileId`, from /api/import/files).
--
-- The database saves the other kinds in batches as before. The background
-- runner then takes each file item in turn (`lab_move_next_file`), brings it
-- in through the same importers people use (a notebook's experiments arrive as
-- drafts; a data file becomes a dataset in the move's project) as the person
-- who started the move, and reports what it made (`finish_lab_move_file`).
-- Old IDs from the old system in a data file are swapped for the moved
-- record's ID first (`lab_move_old_ids`). Undo archives the experiments and
-- datasets a file brought in, unless someone changed them since.
ALTER TABLE api.lab_move_items DROP CONSTRAINT chk_lab_move_items_kind;
--> statement-breakpoint
ALTER TABLE api.lab_move_items ADD CONSTRAINT chk_lab_move_items_kind
  CHECK (kind IN ('people', 'storage', 'projects', 'registry', 'samples', 'materials', 'notebooks', 'datafiles'));
--> statement-breakpoint
ALTER TABLE api.lab_move_items
  ADD COLUMN created_record_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  ADD COLUMN created_dataset_id uuid REFERENCES api.datasets(id) ON DELETE SET NULL;
--> statement-breakpoint
COMMENT ON COLUMN api.lab_move_items.created_record_ids IS 'The experiments a moved-in notebook made.';
--> statement-breakpoint
COMMENT ON COLUMN api.lab_move_items.created_dataset_id IS 'The dataset a moved-in data file made.';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.run_lab_move_batch(p_move_id uuid, p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id, true);
  v_item api.lab_move_items;
  v_done integer := 0;
  v_failed integer := 0;
  v_remaining integer;
  v_message text;
  v_deferred boolean;
  v_started timestamptz := clock_timestamp();
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'a batch is 1 to 1000 items' USING ERRCODE = '22023';
  END IF;
  IF v_move.status = 'undoing' THEN
    RETURN internal.lab_move_undo_batch(v_move, p_limit);
  END IF;
  IF v_move.status <> 'running' THEN
    RETURN jsonb_build_object('done', 0, 'failed', 0, 'status', v_move.status,
      'remaining', (SELECT count(*) FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'pending'));
  END IF;

  -- Each item keeps its own audit entry, but the entries are written together
  -- as the batch's last step. The workspace's event sequence lock is then held
  -- only for that step, not for the whole batch, so other people's saves don't
  -- wait for it or deadlock with it. A failed item's queued entries roll back
  -- with it.
  v_deferred := internal.begin_deferred_change_events();

  FOR v_item IN
    SELECT * FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'pending'
       AND kind NOT IN ('notebooks', 'datafiles') ORDER BY seq LIMIT p_limit
  LOOP
    BEGIN
      PERFORM internal.lab_move_save_item(v_move, v_item);
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      UPDATE api.lab_move_items SET state = 'failed', error = left(v_message, 500), updated_at = now()
       WHERE id = v_item.id;
      v_failed := v_failed + 1;
    END;
    -- A new record takes its kind's ID counter row until the batch commits,
    -- so someone else adding a sample waits for the batch. Stop after about
    -- half a second however many items that is; the runner goes straight on
    -- to the next batch.
    EXIT WHEN clock_timestamp() - v_started > interval '400 milliseconds';
  END LOOP;

  SELECT count(*) INTO v_remaining FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'pending';
  UPDATE api.lab_moves
     SET done_count = done_count + v_done, failed_count = failed_count + v_failed,
         status = CASE WHEN v_remaining = 0 THEN 'done' ELSE status END,
         finished_at = CASE WHEN v_remaining = 0 THEN now() END,
         updated_at = now()
   WHERE id = v_move.id RETURNING * INTO v_move;

  IF v_remaining = 0 THEN
    PERFORM internal.lab_move_emit(v_move, 'finished', jsonb_build_object('counts', internal.lab_move_counts(v_move.id)));
  ELSIF v_move.done_count + v_move.failed_count - v_move.last_progress_at_count >= 2000 THEN
    UPDATE api.lab_moves SET last_progress_at_count = done_count + failed_count WHERE id = v_move.id;
    PERFORM internal.lab_move_emit(v_move, 'progress', jsonb_build_object('remaining', v_remaining));
  END IF;

  PERFORM internal.end_deferred_change_events(v_deferred);

  RETURN jsonb_build_object('done', v_done, 'failed', v_failed, 'remaining', v_remaining, 'status', v_move.status,
    'files', (SELECT count(*) FROM api.lab_move_items
               WHERE move_id = v_move.id AND state = 'pending' AND kind IN ('notebooks', 'datafiles')));
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.add_lab_move_items(p_move_id uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id, true);
  v_added integer;
BEGIN
  IF v_move.status <> 'draft' THEN
    RAISE EXCEPTION 'items can only be added before the move starts' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION '1 to 5000 items are required in one call' USING ERRCODE = '22023';
  END IF;
  IF v_move.item_count + jsonb_array_length(p_items) > 50000 THEN
    RAISE EXCEPTION 'a move brings in at most 50000 items' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e(v)
     WHERE jsonb_typeof(v) <> 'object'
        OR coalesce(v->>'kind', '') NOT IN ('people', 'storage', 'projects', 'registry', 'samples', 'materials',
                                            'notebooks', 'datafiles')
        OR (v->>'kind' = 'notebooks'
            AND coalesce(v->>'fileRecordId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
        OR (v->>'kind' = 'datafiles'
            AND coalesce(v->>'importFileId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
        OR length(coalesce(v->>'key', '')) NOT BETWEEN 1 AND 300
        OR (v->>'kind' <> 'storage' AND length(btrim(coalesce(v->>'name', ''))) = 0)
        OR (v->>'kind' = 'registry' AND coalesce(v->>'recordKind', '') = '')
  ) THEN
    RAISE EXCEPTION 'each item needs a kind, a key and a name (and a recordKind for registry entries, a fileRecordId for notebooks, an importFileId for data files)' USING ERRCODE = '22023';
  END IF;

  INSERT INTO api.lab_move_items (move_id, workspace_id, seq, kind, item_key, payload)
  SELECT v_move.id, v_move.workspace_id, v_move.item_count + e.ord::integer, e.v->>'kind', e.v->>'key', e.v
    FROM jsonb_array_elements(p_items) WITH ORDINALITY e(v, ord);
  GET DIAGNOSTICS v_added = ROW_COUNT;

  UPDATE api.lab_moves SET item_count = item_count + v_added, updated_at = now()
   WHERE id = v_move.id RETURNING * INTO v_move;
  RETURN jsonb_build_object('added', v_added, 'total', v_move.item_count);
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION api.lab_move_already_in(p_source text DEFAULT NULL, p_kinds text[] DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_result jsonb;
BEGIN
  PERFORM api.require_capability(v_ws, 'workspace.admin');

  WITH earlier AS (
    SELECT i AS item, m.source AS move_source
      FROM api.lab_move_items i
      JOIN api.lab_moves m ON m.id = i.move_id
     WHERE m.workspace_id = v_ws
       AND i.state IN ('done', 'kept')
  ), matches AS (
    SELECT (e.item).kind || ':id:' || internal.lab_move_key((e.item).payload->>'oldId') AS key,
           internal.lab_move_target(e.item) AS target
      FROM earlier e
     WHERE internal.lab_move_key((e.item).payload->>'oldId') <> ''
    UNION ALL
    SELECT (e.item).kind || ':name:' || internal.lab_move_key((e.item).payload->>'name'),
           internal.lab_move_target(e.item)
      FROM earlier e
     WHERE (e.item).kind IN ('projects', 'registry', 'samples', 'materials')
       AND internal.lab_move_key((e.item).payload->>'oldId') = ''
       AND internal.lab_move_key((e.item).payload->>'name') <> ''
       AND internal.lab_move_key(e.move_source) = internal.lab_move_key(p_source)
    UNION ALL
    SELECT 'people:email:' || internal.lab_move_key((e.item).payload->>'email'), internal.lab_move_target(e.item)
      FROM earlier e
     WHERE (e.item).kind = 'people' AND internal.lab_move_key((e.item).payload->>'email') <> ''
    UNION ALL
    SELECT 'people:name:' || internal.lab_move_key((e.item).payload->>'name'), internal.lab_move_target(e.item)
      FROM earlier e
     WHERE (e.item).kind = 'people' AND internal.lab_move_key((e.item).payload->>'name') <> ''
    UNION ALL
    -- A notebook or data file an earlier move brought in: same name, same bytes.
    SELECT (e.item).kind || ':file:' || internal.lab_move_key((e.item).payload->>'name') || ':' || lower((e.item).payload->>'sha256'),
           jsonb_build_object('kind', 'existing',
                              'id', coalesce((e.item).created_dataset_id::text, ((e.item).created_record_ids)[1]::text),
                              'label', btrim((e.item).payload->>'name'))
      FROM earlier e
     WHERE (e.item).kind IN ('notebooks', 'datafiles')
       AND coalesce((e.item).payload->>'sha256', '') <> ''
       AND ((e.item).created_dataset_id IS NOT NULL OR cardinality((e.item).created_record_ids) > 0)
    UNION ALL
    SELECT 'people:email:' || internal.lab_move_key(u.email),
           jsonb_build_object('kind', 'existing', 'id', u.id, 'label', u.name)
      FROM api.workspace_memberships wm
      JOIN internal."user" u ON u.id = wm.user_id
     WHERE wm.workspace_id = v_ws AND internal.lab_move_key(u.email) <> ''
    UNION ALL
    SELECT 'people:name:' || internal.lab_move_key(u.name),
           jsonb_build_object('kind', 'existing', 'id', u.id, 'label', u.name)
      FROM api.workspace_memberships wm
      JOIN internal."user" u ON u.id = wm.user_id
     WHERE wm.workspace_id = v_ws AND internal.lab_move_key(u.name) <> ''
  )
  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('key', x.key, 'target', x.target)), '[]'::jsonb)
    INTO v_result
    FROM matches x
   WHERE x.target IS NOT NULL
     AND (p_kinds IS NULL OR split_part(x.key, ':', 1) = ANY (p_kinds));

  RETURN v_result;
END $function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.lab_move_undo_item(p_move api.lab_moves, p_item api.lab_move_items)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_record api.records;
  v_dataset api.datasets;
  v_changed boolean;
BEGIN
  -- A notebook brought its experiments in, a data file its dataset. Each is
  -- archived unless someone changed it after the move saved it.
  IF p_item.kind = 'notebooks' THEN
    SELECT EXISTS (SELECT 1 FROM api.records r
                    WHERE r.id = ANY (p_item.created_record_ids) AND r.archived_at IS NULL
                      AND r.updated_at > p_item.updated_at + interval '1 second')
      INTO v_changed;
    IF v_changed THEN
      UPDATE api.lab_move_items SET state = 'kept', error = 'changed since it moved in', updated_at = now() WHERE id = p_item.id;
      RETURN 'kept';
    END IF;
    UPDATE api.records SET archived_at = now(), updated_at = now(), updated_by_user_id = api.current_user_id()
     WHERE id = ANY (p_item.created_record_ids) AND archived_at IS NULL;
    DELETE FROM api.record_aliases a USING api.moved_in_origins o
     WHERE a.record_id = ANY (p_item.created_record_ids) AND o.record_id = a.record_id
       AND o.move_id = p_move.id AND lower(a.alias) = lower(o.old_id);
    UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
    RETURN 'undone';
  ELSIF p_item.kind = 'datafiles' THEN
    SELECT * INTO v_dataset FROM api.datasets WHERE id = p_item.created_dataset_id FOR UPDATE;
    IF v_dataset.id IS NULL OR v_dataset.archived_at IS NOT NULL THEN
      UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
      RETURN 'skipped';
    END IF;
    IF v_dataset.revision <> coalesce((p_item.payload->>'savedRevision')::bigint, v_dataset.revision) THEN
      UPDATE api.lab_move_items SET state = 'kept', error = 'changed since it moved in', updated_at = now() WHERE id = p_item.id;
      RETURN 'kept';
    END IF;
    UPDATE api.datasets SET archived_at = now(), updated_at = now() WHERE id = v_dataset.id;
    UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
    RETURN 'undone';
  END IF;

  IF p_item.created_record_id IS NOT NULL THEN
    SELECT * INTO v_record FROM api.records WHERE id = p_item.created_record_id FOR UPDATE;
    IF v_record.id IS NULL OR v_record.archived_at IS NOT NULL THEN
      UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
      RETURN 'skipped';
    END IF;
    IF v_record.metadata_version <> p_item.created_metadata_version
       OR EXISTS (
         SELECT 1 FROM api.record_links l
          WHERE l.target_record_id = v_record.id
            AND NOT EXISTS (SELECT 1 FROM api.lab_move_items o
                             WHERE o.move_id = p_move.id AND o.created_record_id = l.source_record_id
                               AND o.state IN ('done', 'undone')))
    THEN
      UPDATE api.lab_move_items SET state = 'kept', updated_at = now(),
             error = CASE WHEN v_record.metadata_version <> p_item.created_metadata_version
                          THEN 'changed since it moved in' ELSE 'used by other work' END
       WHERE id = p_item.id;
      RETURN 'kept';
    END IF;
    -- Free its box position, then archive it.
    UPDATE api.storage_positions SET occupied_record_id = NULL, status = 'available', updated_at = now()
     WHERE occupied_record_id = v_record.id;
    UPDATE api.records SET archived_at = now(), updated_at = now(), updated_by_user_id = api.current_user_id()
     WHERE id = v_record.id;
    DELETE FROM api.record_aliases WHERE record_id = v_record.id AND lower(alias) = lower(coalesce(p_item.payload->>'oldId', ''));
    UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
    RETURN 'undone';
  ELSIF p_item.created_project_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM api.records r WHERE r.project_id = p_item.created_project_id AND r.archived_at IS NULL) THEN
      UPDATE api.lab_move_items SET state = 'kept', error = 'has work in it', updated_at = now() WHERE id = p_item.id;
      RETURN 'kept';
    END IF;
    UPDATE api.projects SET archived_at = now(), updated_at = now() WHERE id = p_item.created_project_id;
    UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
    RETURN 'undone';
  END IF;
  -- People and storage places stay: they are names and empty boxes.
  UPDATE api.lab_move_items SET state = 'undone', updated_at = now() WHERE id = p_item.id;
  RETURN 'skipped';
END $function$;
--> statement-breakpoint

-- The next notebook or data file of a running move, once everything else is
-- saved: `{ id, kind, name, fileRecordId (a notebook's stored file),
-- importFileId (a data file's import upload), sha256, projectId, source }`, or
-- null. The item stays locked until the transaction ends, so two runners
-- never take the same file.
CREATE FUNCTION api.lab_move_next_file(p_move_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id);
  v_item api.lab_move_items;
  v_project uuid;
BEGIN
  IF v_move.status <> 'running' OR EXISTS (
    SELECT 1 FROM api.lab_move_items
     WHERE move_id = v_move.id AND state = 'pending' AND kind NOT IN ('notebooks', 'datafiles')
  ) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_item FROM api.lab_move_items
   WHERE move_id = v_move.id AND state = 'pending' AND kind IN ('notebooks', 'datafiles')
   ORDER BY seq LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_item.id IS NULL THEN
    RETURN NULL;
  END IF;
  v_project := CASE v_item.payload->'project'->>'kind'
    WHEN 'existing' THEN (SELECT p.id FROM api.projects p
                           WHERE p.id::text = v_item.payload->'project'->>'id' AND p.workspace_id = v_move.workspace_id)
    WHEN 'moved' THEN (internal.lab_move_ref(v_move.id, v_item.payload->'project'->>'key')).created_project_id
  END;
  RETURN jsonb_build_object('id', v_item.id, 'kind', v_item.kind, 'name', btrim(v_item.payload->>'name'),
    'fileRecordId', v_item.payload->>'fileRecordId', 'importFileId', v_item.payload->>'importFileId',
    'sha256', v_item.payload->>'sha256', 'recordedApprovals', v_item.payload->>'recordedApprovals',
    'projectId', coalesce(v_project, v_move.project_id), 'source', v_move.source);
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.lab_move_next_file(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.lab_move_next_file(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.lab_move_next_file(uuid) TO authenticated, api_client;
--> statement-breakpoint

-- What each old ID from the old system is now: `{ "<old id>": "<record ID>" }`
-- for every old ID that one record in the lab still answers to. An old ID two
-- records share, or none, is left out.
CREATE FUNCTION api.lab_move_old_ids(p_move_id uuid, p_old_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id);
  v_result jsonb;
BEGIN
  IF cardinality(p_old_ids) > 20000 THEN
    RAISE EXCEPTION 'at most 20000 old IDs in one call' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_object_agg(x.old_id, x.identifier), '{}'::jsonb) INTO v_result
    FROM (
      SELECT o.old_id, min(r.identifier) AS identifier
        FROM unnest(p_old_ids) o(old_id)
        JOIN api.record_aliases a ON a.workspace_id = v_move.workspace_id AND lower(a.alias) = lower(btrim(o.old_id))
        JOIN api.records r ON r.id = a.record_id AND r.archived_at IS NULL AND r.deleted_at IS NULL
       WHERE btrim(o.old_id) <> ''
       GROUP BY o.old_id
      HAVING count(DISTINCT r.id) = 1
    ) x;
  RETURN v_result;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.lab_move_old_ids(uuid, text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.lab_move_old_ids(uuid, text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.lab_move_old_ids(uuid, text[]) TO authenticated, api_client;
--> statement-breakpoint

-- Record what a notebook or data file brought in, or why it couldn't:
-- `p_result` is `{ recordIds, oldIds, datasetId, revision }` (old IDs line up
-- with record IDs; null where the archive gave none) or `{ error }`. Each
-- experiment gets its origin and its old ID as an alias, like every other
-- moved-in record. The move finishes when nothing is left.
CREATE FUNCTION api.finish_lab_move_file(p_item_id uuid, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_item api.lab_move_items;
  v_move api.lab_moves;
  v_ids uuid[];
  v_dataset uuid;
  v_remaining integer;
BEGIN
  SELECT * INTO v_item FROM api.lab_move_items WHERE id = p_item_id FOR UPDATE;
  IF v_item.id IS NULL THEN
    RAISE EXCEPTION 'move item not found' USING ERRCODE = '42501';
  END IF;
  v_move := internal.lab_move_for_admin(v_item.move_id, true);
  IF v_item.state <> 'pending' OR v_item.kind NOT IN ('notebooks', 'datafiles') THEN
    RAISE EXCEPTION 'this item is not a waiting notebook or data file' USING ERRCODE = '22023';
  END IF;

  IF nullif(p_result->>'error', '') IS NOT NULL THEN
    UPDATE api.lab_move_items SET state = 'failed', error = left(p_result->>'error', 500), updated_at = now()
     WHERE id = v_item.id;
    UPDATE api.lab_moves SET failed_count = failed_count + 1, updated_at = now() WHERE id = v_move.id;
  ELSE
    SELECT coalesce(array_agg(r.id ORDER BY e.ord), '{}') INTO v_ids
      FROM jsonb_array_elements_text(coalesce(p_result->'recordIds', '[]'::jsonb)) WITH ORDINALITY e(id, ord)
      JOIN api.records r ON r.id::text = e.id AND r.workspace_id = v_move.workspace_id;
    SELECT d.id INTO v_dataset FROM api.datasets d
     WHERE d.id::text = p_result->>'datasetId' AND d.workspace_id = v_move.workspace_id;

    INSERT INTO api.moved_in_origins (workspace_id, move_id, record_id, source, old_id, recorded_approvals)
    SELECT v_move.workspace_id, v_move.id, r.id, v_move.source,
           nullif(btrim(p_result->'oldIds'->>(r.ord::integer - 1)), ''),
           nullif(v_item.payload->>'recordedApprovals', '')
      FROM unnest(v_ids) WITH ORDINALITY r(id, ord)
    ON CONFLICT DO NOTHING;
    INSERT INTO api.record_aliases (workspace_id, record_id, alias, created_by_user_id)
    SELECT v_move.workspace_id, o.record_id, left(o.old_id, 120), api.current_user_id()
      FROM api.moved_in_origins o
     WHERE o.record_id = ANY (v_ids) AND o.old_id IS NOT NULL
    ON CONFLICT DO NOTHING;

    UPDATE api.lab_move_items
       SET state = 'done', created_record_ids = v_ids, created_dataset_id = v_dataset,
           payload = payload || jsonb_build_object('savedRevision', p_result->'revision'),
           updated_at = now()
     WHERE id = v_item.id;
    UPDATE api.lab_moves SET done_count = done_count + 1, updated_at = now() WHERE id = v_move.id;
  END IF;

  SELECT count(*) INTO v_remaining FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'pending';
  IF v_remaining = 0 THEN
    UPDATE api.lab_moves SET status = 'done', finished_at = now(), updated_at = now()
     WHERE id = v_move.id AND status = 'running' RETURNING * INTO v_move;
    IF FOUND THEN
      PERFORM internal.lab_move_emit(v_move, 'finished', jsonb_build_object('counts', internal.lab_move_counts(v_move.id)));
    END IF;
  END IF;
  RETURN jsonb_build_object('remaining', v_remaining);
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.finish_lab_move_file(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.finish_lab_move_file(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.finish_lab_move_file(uuid, jsonb) TO authenticated, api_client;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('add_lab_move_items', '{"operation":"add_lab_move_items","rpc":"add_lab_move_items","label":"Add items to a lab move","description":"Adds up to 5,000 items a call and 50,000 a move, while the move is a draft. Items are saved in the order given, so send people, then storage, projects, registry entries, samples and materials, with a parent before the samples made from it. Notebooks and data files are saved last, whatever the order. Each item is `{ kind, key, name, oldId?, type?, quantity?, storagePlace?, barcode?, email?, description?, notes?, project?, madeFrom?, firstMadeOn?, firstMadeBy?, recordedApprovals?, recordKind? }`; `kind` is `people`, `storage`, `projects`, `registry` (needs `recordKind`), `samples`, `materials`, `notebooks` (an .eln archive stored as a project file, named by `fileRecordId`; its experiments arrive as drafts) or `datafiles` (a CSV, TSV or Excel file of up to 3,000 rows uploaded through the data import, named by `importFileId`; it becomes a dataset in the project, with old IDs swapped for the records they moved in as). Give a file''s `sha256` so a re-run knows it. A reference to another item of the move is `{ \"kind\": \"moved\", \"key\": \"<its key>\" }`. Returns `{ added, total }`. For owners and admins. A token acts as the person it belongs to.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false},{"name":"p_items","type":"jsonb","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('run_lab_move_batch', '{"operation":"run_lab_move_batch","rpc":"run_lab_move_batch","label":"Save the next batch of a lab move","description":"Saves the next items of a running move in one short transaction. The background runner does this by itself; call it to drive a move from a script or pipeline instead. Returns `{ done, failed, remaining, status, files }`; `files` is the notebooks and data files still waiting, which only the background runner brings in. For owners and admins. A token acts as the person it belongs to. Sends `lab_move.progress` about every 2,000 items and `lab_move.finished` at the end.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false},{"name":"p_limit","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('undo_lab_move', '{"operation":"undo_lab_move","rpc":"undo_lab_move","label":"Undo a lab move","description":"Starts taking the move back: the move becomes `undoing` and the background runner archives its items in short batches, newest first, so others keep working. Each item nobody has changed or used since is archived (for a notebook its experiments, for a data file its dataset), its box position freed and its old ID taken off, so a later move can bring it in again. Nothing is deleted: each item keeps its audit history. An item someone changed, or that other work links to, is kept and listed with the reason in `get_lab_move`, and a project with kept work in it stays. Returns `{ status, items }`; `get_lab_move` shows `undone` when it has finished. For owners and admins. A token acts as the person it belongs to. Sends `lab_move.undone` when it finishes.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('lab_move_already_in', '{"operation":"lab_move_already_in","rpc":"lab_move_already_in","label":"What is already moved in","description":"Returns `[{ key, target }]`: what a new move''s rows may already be. `key` is `<kind>:id:<old id>` for anything an earlier move saved with an old ID; `<kind>:name:<name>` for a project, sample, material or registry entry without one that an earlier move from the same `p_source` saved; `people:email:<email>` or `people:name:<name>` for a member or a person an earlier move named; and `<kind>:file:<name>:<sha256>` for a notebook or data file an earlier move brought in. Values are in lower case with spaces for dashes and underscores. `target` is `{ kind: \"existing\", id, label }` or, for a person without an account, `{ kind: \"former-member\", label }`. A key with more than one target can''t be told apart, so the check asks. For owners and admins. A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_source","type":"text","required":false,"nullable":true},{"name":"p_kinds","type":"text[]","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
