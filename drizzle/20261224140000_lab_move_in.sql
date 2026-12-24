-- Moving a lab in from another system.
--
-- A lab brings its exports once: people, freezers and boxes, projects,
-- registry entries, samples and materials. The browser reads and checks every
-- row first (src/lib/move-in); nothing here is saved until the person starts
-- the move. Then:
--
-- 1. `lab_moves` is the move; `lab_move_items` holds every checked item in the
--    order it is saved, so people come before what they made, storage before
--    what is stored and a parent before the samples made from it.
-- 2. `run_lab_move_batch` saves the next items in one short transaction (500
--    by default), so other people's saves never wait long. The background
--    worker calls it until nothing is left; it can also be called by hand.
--    One item that fails is marked failed with the reason and the rest carry
--    on.
-- 3. Old IDs become record aliases, so search and links by the old ID open the
--    item. A re-run skips what an earlier move brought in.
-- 4. `moved_in_origins` keeps where each item came from: the old system, its
--    old ID, when and by whom it was first made, and any approval recorded
--    there, as text. The old system's people are names only: never users,
--    reviewers, assignees or signers. Nothing is backdated: the item's own
--    created date and creator are the move and the person who ran it.
-- 5. Undo never deletes. It archives every item the move made that nobody has
--    changed since and takes its old ID off, so each keeps its audit history
--    ("moved in", then "archived") and a later move can bring it in again.

CREATE TABLE api.lab_moves (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    source text NOT NULL,
    status text DEFAULT 'draft' NOT NULL,
    project_id uuid REFERENCES api.projects(id) ON DELETE SET NULL,
    storage_room_id uuid REFERENCES api.storage_rooms(id) ON DELETE SET NULL,
    item_count integer DEFAULT 0 NOT NULL,
    done_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    undone_count integer DEFAULT 0 NOT NULL,
    kept_count integer DEFAULT 0 NOT NULL,
    -- Rows the check didn't plan: left out on purpose with a fix, and
    -- matched to something already in Sheetbase. Neither is a failure.
    left_out_count integer DEFAULT 0 NOT NULL,
    already_in_count integer DEFAULT 0 NOT NULL,
    last_progress_at_count integer DEFAULT 0 NOT NULL,
    created_by_user_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    undone_at timestamp with time zone,
    CONSTRAINT chk_lab_moves_source CHECK (length(btrim(source)) BETWEEN 1 AND 80),
    CONSTRAINT chk_lab_moves_status CHECK (status IN ('draft', 'running', 'stopped', 'done', 'undoing', 'undone')),
    CONSTRAINT chk_lab_moves_items CHECK (item_count BETWEEN 0 AND 50000),
    CONSTRAINT chk_lab_moves_skipped CHECK (left_out_count >= 0 AND already_in_count >= 0)
);
--> statement-breakpoint
ALTER TABLE api.lab_moves OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.lab_moves IS 'One move of a lab from another system: its exports, checked in the browser, saved in short batches in the background.';
--> statement-breakpoint
CREATE INDEX idx_lab_moves_workspace ON api.lab_moves (workspace_id, created_at DESC);
--> statement-breakpoint
ALTER TABLE api.lab_moves ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY lab_moves_select ON api.lab_moves FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.has_capability(workspace_id, 'workspace.admin'));
--> statement-breakpoint
GRANT SELECT ON TABLE api.lab_moves TO authenticated;
--> statement-breakpoint

CREATE TABLE api.lab_move_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    move_id uuid NOT NULL REFERENCES api.lab_moves(id) ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    seq integer NOT NULL,
    kind text NOT NULL,
    item_key text NOT NULL,
    payload jsonb NOT NULL,
    state text DEFAULT 'pending' NOT NULL,
    -- What the item became: a record, a project, a storage position, or for a
    -- person a member's user id or only a name.
    created_record_id uuid,
    created_project_id uuid,
    user_id text,
    person_name text,
    created_metadata_version integer,
    error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_lab_move_items_kind CHECK (kind IN ('people', 'storage', 'projects', 'registry', 'samples', 'materials')),
    CONSTRAINT chk_lab_move_items_state CHECK (state IN ('pending', 'done', 'failed', 'undone', 'kept')),
    CONSTRAINT chk_lab_move_items_key CHECK (length(item_key) BETWEEN 1 AND 300),
    CONSTRAINT uq_lab_move_items_key UNIQUE (move_id, item_key),
    CONSTRAINT uq_lab_move_items_seq UNIQUE (move_id, seq)
);
--> statement-breakpoint
ALTER TABLE api.lab_move_items OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.lab_move_items IS 'Every checked item of a lab move, in the order it is saved, and what it became.';
--> statement-breakpoint
CREATE INDEX idx_lab_move_items_pending ON api.lab_move_items (move_id, seq) WHERE state = 'pending';
--> statement-breakpoint
CREATE INDEX idx_lab_move_items_record ON api.lab_move_items (created_record_id) WHERE created_record_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE api.lab_move_items ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY lab_move_items_select ON api.lab_move_items FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.has_capability(workspace_id, 'workspace.admin'));
--> statement-breakpoint
GRANT SELECT ON TABLE api.lab_move_items TO authenticated;
--> statement-breakpoint

CREATE TABLE api.moved_in_origins (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    move_id uuid NOT NULL REFERENCES api.lab_moves(id) ON DELETE CASCADE,
    record_id uuid REFERENCES api.records(id) ON DELETE CASCADE,
    project_id uuid REFERENCES api.projects(id) ON DELETE CASCADE,
    source text NOT NULL,
    old_id text,
    first_made_on date,
    first_made_by_name text,
    first_made_by_user_id text,
    recorded_approvals text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_moved_in_origins_target CHECK ((record_id IS NULL) <> (project_id IS NULL)),
    CONSTRAINT chk_moved_in_origins_approvals CHECK (recorded_approvals IS NULL OR length(recorded_approvals) <= 2000)
);
--> statement-breakpoint
ALTER TABLE api.moved_in_origins OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.moved_in_origins IS 'Where a moved-in item came from, as recorded in the old system. Shown as history, never as Sheetbase''s own dates, people or signatures.';
--> statement-breakpoint
CREATE UNIQUE INDEX uq_moved_in_origins_record ON api.moved_in_origins (record_id) WHERE record_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX uq_moved_in_origins_project ON api.moved_in_origins (project_id) WHERE project_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE api.moved_in_origins ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY moved_in_origins_select ON api.moved_in_origins FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY moved_in_origins_select_api_client ON api.moved_in_origins FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.moved_in_origins TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('lab_move.started'), ('lab_move.progress'), ('lab_move.finished'), ('lab_move.undone')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('lab_move.started'), ('lab_move.progress'), ('lab_move.finished'), ('lab_move.undone')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  IF position('''lab_move''::text' IN v_def) = 0 THEN
    v_def := replace(v_def, '::text]', '::text, ''lab_move''::text]');
  END IF;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- Owners and admins move a lab in; the move must be in the active workspace.
CREATE FUNCTION internal.lab_move_for_admin(p_move_id uuid, p_lock boolean DEFAULT false)
 RETURNS api.lab_moves
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_move api.lab_moves;
BEGIN
  PERFORM api.require_capability(v_ws, 'workspace.admin');
  IF p_lock THEN
    SELECT * INTO v_move FROM api.lab_moves WHERE id = p_move_id AND workspace_id = v_ws FOR UPDATE;
  ELSE
    SELECT * INTO v_move FROM api.lab_moves WHERE id = p_move_id AND workspace_id = v_ws;
  END IF;
  IF v_move.id IS NULL THEN
    RAISE EXCEPTION 'move not found in active workspace' USING ERRCODE = '42501';
  END IF;
  RETURN v_move;
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_for_admin(uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_for_admin(uuid, boolean) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION internal.lab_move_counts(p_move_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT coalesce(jsonb_object_agg(kind, counts), '{}'::jsonb)
    FROM (
      SELECT kind, jsonb_build_object(
               'total', count(*),
               'done', count(*) FILTER (WHERE state = 'done'),
               'failed', count(*) FILTER (WHERE state = 'failed'),
               'pending', count(*) FILTER (WHERE state = 'pending'),
               'undone', count(*) FILTER (WHERE state = 'undone'),
               'kept', count(*) FILTER (WHERE state = 'kept')) AS counts
        FROM api.lab_move_items WHERE move_id = p_move_id GROUP BY kind
    ) k
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_counts(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_counts(uuid) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION internal.lab_move_emit(p_move api.lab_moves, p_effect text, p_extra jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM internal.emit_change_event(p_move.workspace_id, 'lab_move', p_move.id, 'update', NULL, p_move.project_id,
    jsonb_build_object('effect', p_effect, 'moveId', p_move.id, 'source', p_move.source,
      'status', p_move.status, 'items', p_move.item_count, 'done', p_move.done_count,
      'failed', p_move.failed_count, 'undone', p_move.undone_count) || coalesce(p_extra, '{}'::jsonb));
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_emit(api.lab_moves, text, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_emit(api.lab_moves, text, jsonb) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.create_lab_move(p_source text, p_project_id uuid DEFAULT NULL, p_storage_room_id uuid DEFAULT NULL,
                                    p_left_out integer DEFAULT 0, p_already_in integer DEFAULT 0)
 RETURNS api.lab_moves
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_move api.lab_moves;
BEGIN
  PERFORM api.require_capability(v_ws, 'workspace.admin');
  IF p_project_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM api.projects WHERE id = p_project_id AND workspace_id = v_ws) THEN
    RAISE EXCEPTION 'project not found in active workspace' USING ERRCODE = '42501';
  END IF;
  IF p_storage_room_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM api.storage_rooms WHERE id = p_storage_room_id AND workspace_id = v_ws) THEN
    RAISE EXCEPTION 'room not found in active workspace' USING ERRCODE = '42501';
  END IF;
  INSERT INTO api.lab_moves (workspace_id, source, project_id, storage_room_id, created_by_user_id,
                             left_out_count, already_in_count)
    VALUES (v_ws, btrim(coalesce(p_source, '')), p_project_id, p_storage_room_id, api.current_user_id(),
            greatest(coalesce(p_left_out, 0), 0), greatest(coalesce(p_already_in, 0), 0))
    RETURNING * INTO v_move;
  RETURN v_move;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.create_lab_move(text, uuid, uuid, integer, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_lab_move(text, uuid, uuid, integer, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.create_lab_move(text, uuid, uuid, integer, integer) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.add_lab_move_items(p_move_id uuid, p_items jsonb)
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
        OR coalesce(v->>'kind', '') NOT IN ('people', 'storage', 'projects', 'registry', 'samples', 'materials')
        OR length(coalesce(v->>'key', '')) NOT BETWEEN 1 AND 300
        OR (v->>'kind' <> 'storage' AND length(btrim(coalesce(v->>'name', ''))) = 0)
        OR (v->>'kind' = 'registry' AND coalesce(v->>'recordKind', '') = '')
  ) THEN
    RAISE EXCEPTION 'each item needs a kind, a key and a name (and a recordKind for registry entries)' USING ERRCODE = '22023';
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
ALTER FUNCTION api.add_lab_move_items(uuid, jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.add_lab_move_items(uuid, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.add_lab_move_items(uuid, jsonb) TO authenticated, api_client;
--> statement-breakpoint

-- Old IDs that earlier moves brought in and that are still here, as the
-- engine's "<kind>:<valueKey>" so a re-run skips them.
-- The key two spellings of one value share, as src/lib/move-in/values.ts
-- valueKey makes it: case, spaces, underscores and dashes aside.
CREATE FUNCTION internal.lab_move_key(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT btrim(regexp_replace(lower(coalesce(p_text, '')), '[\s_\-]+', ' ', 'g'))
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_key(text) OWNER TO migrator;
--> statement-breakpoint

-- What an item an earlier move saved became, as a value choice the check can
-- put in a reference: a record or project, a member, or a name only.
CREATE FUNCTION internal.lab_move_target(p_item api.lab_move_items)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_item.created_record_id IS NOT NULL THEN
      jsonb_build_object('kind', 'existing', 'id', p_item.created_record_id, 'label', btrim(p_item.payload->>'name'))
    WHEN p_item.created_project_id IS NOT NULL THEN
      jsonb_build_object('kind', 'existing', 'id', p_item.created_project_id, 'label', btrim(p_item.payload->>'name'))
    WHEN p_item.user_id IS NOT NULL THEN
      jsonb_build_object('kind', 'existing', 'id', p_item.user_id,
                         'label', coalesce((SELECT u.name FROM internal."user" u WHERE u.id = p_item.user_id), btrim(p_item.payload->>'name')))
    WHEN p_item.person_name IS NOT NULL THEN
      jsonb_build_object('kind', 'former-member', 'label', p_item.person_name)
  END
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_target(api.lab_move_items) OWNER TO migrator;
--> statement-breakpoint

-- What is already in Sheetbase that a new move's rows may be, so a re-run
-- never makes a second copy. Each match is `{ key, target }`:
--   `<kind>:id:<old id>`      anything an earlier move saved with that old ID
--   `<kind>:name:<name>`      a project or record without an old ID that an
--                             earlier move from the same source saved
--   `people:email:<email>`    a member, or a person an earlier move named
--   `people:name:<name>`      the same, by name
-- A key with more than one target can't be told apart: the check asks.
CREATE FUNCTION api.lab_move_already_in(p_source text DEFAULT NULL, p_kinds text[] DEFAULT NULL)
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
ALTER FUNCTION api.lab_move_already_in(text, text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.lab_move_already_in(text, text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.lab_move_already_in(text, text[]) TO authenticated, api_client;
--> statement-breakpoint

-- The item a moved-in reference points at, by its item key in this move.
CREATE FUNCTION internal.lab_move_ref(p_move_id uuid, p_key text)
 RETURNS api.lab_move_items
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT * FROM api.lab_move_items WHERE move_id = p_move_id AND item_key = p_key AND state = 'done'
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_ref(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_ref(uuid, text) FROM PUBLIC;
--> statement-breakpoint

-- A short code for a new freezer from its name, unique in the room.
CREATE FUNCTION internal.lab_move_code(p_name text, p_taken text[])
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_base text := left(nullif(upper(regexp_replace(p_name, '[^A-Za-z0-9]+', '', 'g')), ''), 8);
  v_code text;
  n integer := 1;
BEGIN
  v_base := coalesce(v_base, 'UNIT');
  v_code := v_base;
  WHILE v_code = ANY (p_taken) LOOP
    n := n + 1;
    v_code := left(v_base, 6) || n::text;
  END LOOP;
  RETURN v_code;
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_code(text, text[]) OWNER TO migrator;
--> statement-breakpoint

-- Find or make the place a storage path names, read from the right: a well
-- label (A1, H12) is the position, then the box, the rack and the freezer.
-- Missing levels get plain names; a missing shelf is "Shelf 1". Existing
-- freezers, racks and boxes with the same name are used, not copied. A new
-- box is made big enough for every position this move puts in it (at least
-- 9 by 9). Returns the position, or NULL when the path names no position.
CREATE FUNCTION internal.lab_move_place(p_move api.lab_moves, p_parts text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_parts text[] := array_remove(p_parts, NULL);
  v_n integer := coalesce(array_length(v_parts, 1), 0);
  v_label text;
  v_box_name text;
  v_rack_name text;
  v_unit_name text;
  v_room uuid := p_move.storage_room_id;
  v_unit uuid;
  v_shelf uuid;
  v_rack uuid;
  v_box api.storage_boxes;
  v_position uuid;
  v_rows integer := 9;
  v_cols integer := 9;
  v_prefix text;
BEGIN
  IF v_n = 0 THEN RETURN NULL; END IF;
  IF upper(v_parts[v_n]) ~ '^[A-Z]\s*0?\d{1,2}$' THEN
    v_label := regexp_replace(upper(v_parts[v_n]), '^([A-Z])\s*0?(\d{1,2})$', '\1\2');
    v_n := v_n - 1;
  END IF;
  IF v_label IS NULL OR v_n = 0 THEN RETURN NULL; END IF;
  v_box_name := v_parts[v_n];
  v_rack_name := CASE WHEN v_n >= 2 THEN v_parts[v_n - 1] ELSE 'Rack 1' END;
  v_unit_name := CASE WHEN v_n >= 3 THEN array_to_string(v_parts[1:v_n - 2], ' ') ELSE 'Moved-in freezer' END;

  IF v_room IS NULL THEN
    RAISE EXCEPTION 'choose the room new freezers go in' USING ERRCODE = '22023';
  END IF;

  SELECT u.id INTO v_unit FROM api.storage_units u JOIN api.storage_rooms r ON r.id = u.room_id
   WHERE u.workspace_id = p_move.workspace_id AND u.archived_at IS NULL AND lower(u.name) = lower(v_unit_name)
   ORDER BY (u.room_id = v_room) DESC, u.created_at LIMIT 1;
  IF v_unit IS NULL THEN
    INSERT INTO api.storage_units (workspace_id, room_id, name, code)
      VALUES (p_move.workspace_id, v_room, v_unit_name,
              internal.lab_move_code(v_unit_name, ARRAY(SELECT code FROM api.storage_units WHERE room_id = v_room)))
      RETURNING id INTO v_unit;
  END IF;

  SELECT s.id INTO v_shelf FROM api.storage_shelves s
   WHERE s.unit_id = v_unit AND s.archived_at IS NULL ORDER BY s.position LIMIT 1;
  IF v_shelf IS NULL THEN
    INSERT INTO api.storage_shelves (workspace_id, unit_id, name, position)
      VALUES (p_move.workspace_id, v_unit, 'Shelf 1', 1) RETURNING id INTO v_shelf;
  END IF;

  SELECT r.id INTO v_rack FROM api.storage_racks r JOIN api.storage_shelves s ON s.id = r.shelf_id
   WHERE s.unit_id = v_unit AND r.archived_at IS NULL AND lower(r.name) = lower(v_rack_name) LIMIT 1;
  IF v_rack IS NULL THEN
    INSERT INTO api.storage_racks (workspace_id, shelf_id, name, position)
      VALUES (p_move.workspace_id, v_shelf, v_rack_name,
              (SELECT coalesce(max(position), 0) + 1 FROM api.storage_racks WHERE shelf_id = v_shelf))
      RETURNING id INTO v_rack;
  END IF;

  SELECT * INTO v_box FROM api.storage_boxes b
   WHERE b.rack_id = v_rack AND b.archived_at IS NULL AND lower(b.name) = lower(v_box_name) LIMIT 1;
  IF v_box.id IS NULL THEN
    -- Size the box for every position this move puts in it.
    v_prefix := lower(array_to_string(v_parts[1:v_n], ' › '));
    SELECT greatest(9, coalesce(max(ascii(substr(lbl, 1, 1)) - 64), 0)),
           greatest(9, coalesce(max(substr(lbl, 2)::integer), 0))
      INTO v_rows, v_cols
      FROM (
        SELECT regexp_replace(upper(i.payload->'storagePlace'->>(jsonb_array_length(i.payload->'storagePlace') - 1)),
                              '^([A-Z])\s*0?(\d{1,2})$', '\1\2') AS lbl
          FROM api.lab_move_items i
         WHERE i.move_id = p_move.id
           AND jsonb_typeof(i.payload->'storagePlace') = 'array'
           AND jsonb_array_length(i.payload->'storagePlace') >= 2
           AND lower(array_to_string(ARRAY(
                 SELECT jsonb_array_elements_text(i.payload->'storagePlace')
                 LIMIT jsonb_array_length(i.payload->'storagePlace') - 1), ' › ')) = v_prefix
      ) p
     WHERE lbl ~ '^[A-Z]\d{1,2}$';
    v_rows := least(v_rows, 26);
    v_cols := least(v_cols, 26);
    INSERT INTO api.storage_boxes (workspace_id, rack_id, name, code, rows, cols, capacity)
      VALUES (p_move.workspace_id, v_rack, v_box_name, left(v_box_name, 40), v_rows, v_cols, v_rows * v_cols)
      RETURNING * INTO v_box;
    INSERT INTO api.storage_positions (workspace_id, box_id, row_index, col_index, label, status)
    SELECT p_move.workspace_id, v_box.id, r, c, chr(65 + r) || (c + 1)::text, 'available'
      FROM generate_series(0, v_rows - 1) r, generate_series(0, v_cols - 1) c;
  END IF;

  SELECT id INTO v_position FROM api.storage_positions WHERE box_id = v_box.id AND label = v_label;
  IF v_position IS NULL THEN
    RAISE EXCEPTION 'position % is outside box %', v_label, v_box_name USING ERRCODE = '22023';
  END IF;
  RETURN v_position;
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_place(api.lab_moves, text[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_place(api.lab_moves, text[]) FROM PUBLIC;
--> statement-breakpoint

-- Text of a value choice from the engine: an existing term, a new one, or
-- nothing.
CREATE FUNCTION internal.lab_move_choice_label(p_choice jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_choice->>'kind' IN ('existing', 'new', 'former-member') THEN nullif(btrim(p_choice->>'label'), '') END
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_choice_label(jsonb) OWNER TO migrator;
--> statement-breakpoint

-- Save one item. Raises on a problem; the caller marks the item failed.
CREATE FUNCTION internal.lab_move_save_item(p_move api.lab_moves, p_item api.lab_move_items)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v api.lab_move_items := p_item;
  p jsonb := p_item.payload;
  v_user text;
  v_name text;
  v_ref api.lab_move_items;
  v_project uuid := p_move.project_id;
  v_kind text;
  v_props jsonb;
  v_record api.records;
  v_project_row api.projects;
  v_position uuid;
  v_maker_name text;
  v_maker_user text;
  v_parent uuid;
  v_place text[];
BEGIN
  IF v.kind = 'people' THEN
    -- A member with the same email, else a name only. Never an account.
    SELECT u.id INTO v_user
      FROM internal."user" u
      JOIN api.workspace_memberships m ON m.user_id = u.id AND m.workspace_id = p_move.workspace_id
     WHERE lower(u.email) = lower(btrim(coalesce(p->>'email', ''))) AND btrim(coalesce(p->>'email', '')) <> ''
     LIMIT 1;
    UPDATE api.lab_move_items SET state = 'done', user_id = v_user,
           person_name = CASE WHEN v_user IS NULL THEN btrim(p->>'name') END, error = NULL, updated_at = now()
     WHERE id = v.id;
    RETURN;
  END IF;

  IF v.kind = 'storage' THEN
    SELECT ARRAY(SELECT jsonb_array_elements_text(p->'storagePlace')) INTO v_place;
    -- A path without a position still makes its freezer, rack and box.
    PERFORM internal.lab_move_place(p_move, v_place || ARRAY['A1']);
    UPDATE api.lab_move_items SET state = 'done', error = NULL, updated_at = now() WHERE id = v.id;
    RETURN;
  END IF;

  -- Who first made it, as recorded in the old system.
  IF p->'firstMadeBy'->>'kind' = 'moved' THEN
    v_ref := internal.lab_move_ref(p_move.id, p->'firstMadeBy'->>'key');
    v_maker_user := v_ref.user_id;
    v_maker_name := coalesce(v_ref.person_name, (SELECT name FROM internal."user" WHERE id = v_ref.user_id));
  ELSIF p->'firstMadeBy'->>'kind' = 'existing' THEN
    v_maker_user := p->'firstMadeBy'->>'id';
    v_maker_name := p->'firstMadeBy'->>'label';
    IF NOT EXISTS (SELECT 1 FROM api.workspace_memberships WHERE workspace_id = p_move.workspace_id AND user_id = v_maker_user) THEN
      v_maker_user := NULL;
    END IF;
  ELSE
    v_maker_name := internal.lab_move_choice_label(p->'firstMadeBy');
  END IF;

  IF v.kind = 'projects' THEN
    SELECT * INTO v_project_row FROM api.create_project(btrim(p->>'name'));
    IF nullif(btrim(coalesce(p->>'description', '')), '') IS NOT NULL THEN
      UPDATE api.projects SET description = left(p->>'description', 4000) WHERE id = v_project_row.id;
    END IF;
    INSERT INTO api.moved_in_origins (workspace_id, move_id, project_id, source, old_id, first_made_on,
                                      first_made_by_name, first_made_by_user_id, recorded_approvals)
      VALUES (p_move.workspace_id, p_move.id, v_project_row.id, p_move.source, nullif(p->>'oldId', ''),
              (p->>'firstMadeOn')::date, v_maker_name, v_maker_user, nullif(p->>'recordedApprovals', ''));
    UPDATE api.lab_move_items SET state = 'done', created_project_id = v_project_row.id, error = NULL, updated_at = now()
     WHERE id = v.id;
    RETURN;
  END IF;

  -- Records: samples, materials and registry entries.
  IF p->'project'->>'kind' = 'moved' THEN
    v_ref := internal.lab_move_ref(p_move.id, p->'project'->>'key');
    v_project := coalesce(v_ref.created_project_id, v_project);
  ELSIF p->'project'->>'kind' = 'existing' THEN
    SELECT id INTO v_project FROM api.projects
     WHERE id = (p->'project'->>'id')::uuid AND workspace_id = p_move.workspace_id;
  END IF;

  v_kind := CASE v.kind WHEN 'samples' THEN 'sample' WHEN 'materials' THEN 'material' ELSE p->>'recordKind' END;
  v_props := jsonb_strip_nulls(jsonb_build_object(
    CASE WHEN v_kind = 'material' THEN 'materialType' ELSE 'sampleType' END,
      CASE WHEN v.kind IN ('samples', 'materials') THEN internal.lab_move_choice_label(p->'type') END,
    'quantity', (p->'quantity'->>'value')::numeric,
    'quantityUnit', nullif(p->'quantity'->>'unit', ''),
    'barcode', nullif(btrim(coalesce(p->>'barcode', '')), ''),
    'notes', nullif(btrim(coalesce(p->>'notes', '')), ''),
    'description', nullif(btrim(coalesce(p->>'description', '')), ''),
    'storageLocation', CASE WHEN jsonb_typeof(p->'storagePlace') = 'array'
      THEN array_to_string(ARRAY(SELECT jsonb_array_elements_text(p->'storagePlace')), ' › ') END
  ));

  SELECT * INTO v_record FROM api.create_model_record(
    p_project_id => v_project,
    p_kind => v_kind,
    p_title => left(btrim(p->>'name'), 300),
    p_status => CASE WHEN v.kind IN ('samples', 'materials') THEN 'available' ELSE 'draft' END,
    p_tags => ARRAY[]::text[],
    p_properties => v_props,
    p_custom_fields => '{}'::jsonb
  );

  IF nullif(btrim(coalesce(p->>'oldId', '')), '') IS NOT NULL THEN
    INSERT INTO api.record_aliases (workspace_id, record_id, alias, created_by_user_id)
      VALUES (p_move.workspace_id, v_record.id, left(btrim(p->>'oldId'), 120), api.current_user_id())
      ON CONFLICT DO NOTHING;
  END IF;

  INSERT INTO api.moved_in_origins (workspace_id, move_id, record_id, source, old_id, first_made_on,
                                    first_made_by_name, first_made_by_user_id, recorded_approvals)
    VALUES (p_move.workspace_id, p_move.id, v_record.id, p_move.source, nullif(p->>'oldId', ''),
            (p->>'firstMadeOn')::date, v_maker_name, v_maker_user, nullif(p->>'recordedApprovals', ''));

  -- Made from another sample in this move: an upstream link.
  IF p->'madeFrom'->>'kind' IN ('moved', 'existing') THEN
    IF p->'madeFrom'->>'kind' = 'moved' THEN
      v_ref := internal.lab_move_ref(p_move.id, p->'madeFrom'->>'key');
      v_parent := v_ref.created_record_id;
    ELSE
      -- A parent an earlier move brought in.
      SELECT id INTO v_parent FROM api.records
       WHERE id = (p->'madeFrom'->>'id')::uuid AND workspace_id = p_move.workspace_id;
    END IF;
    IF v_parent IS NOT NULL THEN
      PERFORM api.create_record_link(v_record.id, 'sample',
        (SELECT identifier FROM api.records WHERE id = v_parent), 'upstream', v_parent, NULL);
    END IF;
  END IF;

  -- Put a sample in its box position, the same way a person would.
  IF v.kind = 'samples' AND jsonb_typeof(p->'storagePlace') = 'array' THEN
    v_position := internal.lab_move_place(p_move, ARRAY(SELECT jsonb_array_elements_text(p->'storagePlace')));
    IF v_position IS NOT NULL THEN
      SELECT * INTO v_record FROM api.records WHERE id = v_record.id;
      SELECT * INTO v_record FROM api.move_sample_to_position(v_record.id, v_position, v_record.metadata_version,
        'Moved in from ' || p_move.source);
    END IF;
  END IF;

  SELECT * INTO v_record FROM api.records WHERE id = v_record.id;
  UPDATE api.lab_move_items SET state = 'done', created_record_id = v_record.id,
         created_metadata_version = v_record.metadata_version, error = NULL, updated_at = now()
   WHERE id = v.id;
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_save_item(api.lab_moves, api.lab_move_items) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_save_item(api.lab_moves, api.lab_move_items) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.start_lab_move(p_move_id uuid)
 RETURNS api.lab_moves
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id, true);
BEGIN
  IF v_move.status NOT IN ('draft', 'stopped') THEN
    RAISE EXCEPTION 'this move is %', v_move.status USING ERRCODE = '22023';
  END IF;
  IF v_move.item_count = 0 THEN
    RAISE EXCEPTION 'add the checked items before starting the move' USING ERRCODE = '22023';
  END IF;
  -- Failed items get another try when a stopped or finished move resumes.
  UPDATE api.lab_move_items SET state = 'pending', error = NULL WHERE move_id = v_move.id AND state = 'failed';
  UPDATE api.lab_moves
     SET status = 'running', started_at = coalesce(started_at, now()), finished_at = NULL,
         failed_count = 0, updated_at = now()
   WHERE id = v_move.id RETURNING * INTO v_move;
  PERFORM internal.lab_move_emit(v_move, 'started');
  RETURN v_move;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.start_lab_move(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.start_lab_move(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.start_lab_move(uuid) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.run_lab_move_batch(p_move_id uuid, p_limit integer DEFAULT 500)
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
    SELECT * FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'pending' ORDER BY seq LIMIT p_limit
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

  RETURN jsonb_build_object('done', v_done, 'failed', v_failed, 'remaining', v_remaining, 'status', v_move.status);
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.run_lab_move_batch(uuid, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.run_lab_move_batch(uuid, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.run_lab_move_batch(uuid, integer) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.stop_lab_move(p_move_id uuid)
 RETURNS api.lab_moves
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id, true);
BEGIN
  IF v_move.status <> 'running' THEN
    RAISE EXCEPTION 'this move is not running' USING ERRCODE = '22023';
  END IF;
  UPDATE api.lab_moves SET status = 'stopped', updated_at = now() WHERE id = v_move.id RETURNING * INTO v_move;
  RETURN v_move;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.stop_lab_move(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.stop_lab_move(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.stop_lab_move(uuid) TO authenticated, api_client;
--> statement-breakpoint

-- Undo archives, never deletes: each item keeps its audit history. An item
-- someone changed since it moved in, or that something outside the move now
-- links to, is kept and listed. Old IDs come off the archived items so a
-- later move can bring them in again.
-- Take back one item a move saved. Returns 'undone', 'kept' (someone changed
-- or used it since; the reason goes in error) or 'skipped' (people and storage
-- places stay).
CREATE FUNCTION internal.lab_move_undo_item(p_move api.lab_moves, p_item api.lab_move_items)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_record api.records;
BEGIN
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
ALTER FUNCTION internal.lab_move_undo_item(api.lab_moves, api.lab_move_items) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_undo_item(api.lab_moves, api.lab_move_items) FROM PUBLIC;
--> statement-breakpoint

-- Undo the next items of an undoing move, newest first, for about half a
-- second, with their audit entries written together at the end.
CREATE FUNCTION internal.lab_move_undo_batch(p_move api.lab_moves, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := p_move;
  v_item api.lab_move_items;
  v_undone integer := 0;
  v_kept integer := 0;
  v_result text;
  v_remaining integer;
  v_deferred boolean := internal.begin_deferred_change_events();
  v_started timestamptz := clock_timestamp();
BEGIN
  FOR v_item IN
    SELECT * FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'done' ORDER BY seq DESC LIMIT p_limit
  LOOP
    v_result := internal.lab_move_undo_item(v_move, v_item);
    v_undone := v_undone + (v_result = 'undone')::integer;
    v_kept := v_kept + (v_result = 'kept')::integer;
    EXIT WHEN clock_timestamp() - v_started > interval '400 milliseconds';
  END LOOP;

  SELECT count(*) INTO v_remaining FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'done';
  UPDATE api.lab_moves
     SET undone_count = undone_count + v_undone, kept_count = kept_count + v_kept,
         status = CASE WHEN v_remaining = 0 THEN 'undone' ELSE status END,
         undone_at = CASE WHEN v_remaining = 0 THEN now() END,
         updated_at = now()
   WHERE id = v_move.id RETURNING * INTO v_move;

  IF v_remaining = 0 THEN
    PERFORM internal.lab_move_emit(v_move, 'undone', jsonb_build_object('kept', v_move.kept_count));
  END IF;

  PERFORM internal.end_deferred_change_events(v_deferred);

  RETURN jsonb_build_object('done', 0, 'failed', 0, 'undone', v_undone, 'kept', v_kept,
                            'remaining', v_remaining, 'status', v_move.status);
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_move_undo_batch(api.lab_moves, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_move_undo_batch(api.lab_moves, integer) FROM PUBLIC;
--> statement-breakpoint

-- Start taking a finished or stopped move back. The runner archives its items
-- in short batches, like saving them, so others keep working; get_lab_move
-- shows the status as 'undoing' and then 'undone'.
CREATE FUNCTION api.undo_lab_move(p_move_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(p_move_id, true);
BEGIN
  IF v_move.status NOT IN ('done', 'stopped') THEN
    RAISE EXCEPTION 'only a finished or stopped move can be undone' USING ERRCODE = '22023';
  END IF;
  UPDATE api.lab_moves SET status = 'undoing', updated_at = now() WHERE id = v_move.id RETURNING * INTO v_move;
  RETURN jsonb_build_object('status', v_move.status,
    'items', (SELECT count(*) FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'done'));
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.undo_lab_move(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.undo_lab_move(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.undo_lab_move(uuid) TO authenticated, api_client;
--> statement-breakpoint

CREATE FUNCTION api.get_lab_move(p_move_id uuid DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_move api.lab_moves := internal.lab_move_for_admin(coalesce(p_move_id, (
    SELECT m.id FROM api.lab_moves m
     WHERE m.workspace_id = api.current_workspace_id()
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1)));
BEGIN
  RETURN to_jsonb(v_move) || jsonb_build_object(
    'counts', internal.lab_move_counts(v_move.id),
    'failed', coalesce((
      SELECT jsonb_agg(jsonb_build_object('kind', kind, 'key', item_key, 'name', payload->>'name',
                                          'oldId', payload->>'oldId', 'row', payload->'row',
                                          'fileId', payload->>'fileId', 'error', error) ORDER BY seq)
        FROM (SELECT * FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'failed' ORDER BY seq LIMIT 500) f
    ), '[]'::jsonb),
    'kept', coalesce((
      SELECT jsonb_agg(jsonb_build_object('kind', i.kind, 'recordId', i.created_record_id,
                                          'projectId', i.created_project_id, 'name', i.payload->>'name',
                                          'reason', i.error) ORDER BY i.seq)
        FROM (SELECT * FROM api.lab_move_items WHERE move_id = v_move.id AND state = 'kept' ORDER BY seq LIMIT 500) i
    ), '[]'::jsonb));
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.get_lab_move(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.get_lab_move(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.get_lab_move(uuid) TO authenticated, api_client;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_lab_move', '{"operation":"create_lab_move","rpc":"create_lab_move","label":"Start moving a lab in","description":"Opens a move in `draft`. Add the checked items with `add_lab_move_items`, then `start_lab_move`. `p_project_id` is the project for items that name none; `p_storage_room_id` is the room new freezers go in. Nothing is saved until the move starts. For owners and admins. A token acts as the person it belongs to.","arguments":[{"name":"p_source","type":"text","required":true,"nullable":false},{"name":"p_project_id","type":"uuid","required":false,"nullable":true},{"name":"p_storage_room_id","type":"uuid","required":false,"nullable":true},{"name":"p_left_out","type":"integer","required":false,"nullable":true},{"name":"p_already_in","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('add_lab_move_items', '{"operation":"add_lab_move_items","rpc":"add_lab_move_items","label":"Add items to a lab move","description":"Adds up to 5,000 items a call and 50,000 a move, while the move is a draft. Items are saved in the order given, so send people, then storage, projects, registry entries, samples and materials, with a parent before the samples made from it. Each item is `{ kind, key, name, oldId?, type?, quantity?, storagePlace?, barcode?, email?, description?, notes?, project?, madeFrom?, firstMadeOn?, firstMadeBy?, recordedApprovals?, recordKind? }`; `kind` is `people`, `storage`, `projects`, `registry` (needs `recordKind`), `samples` or `materials`. A reference to another item of the move is `{ \"kind\": \"moved\", \"key\": \"<its key>\" }`. Returns `{ added, total }`. For owners and admins. A token acts as the person it belongs to.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false},{"name":"p_items","type":"jsonb","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('start_lab_move', '{"operation":"start_lab_move","rpc":"start_lab_move","label":"Start a lab move","description":"Starts the move. The items are saved in the background in batches of 500, as the person who started it; one item that fails is listed with the reason and the rest carry on. Starting a stopped or finished move again tries its failed items once more. For owners and admins. A token acts as the person it belongs to. Sends `lab_move.started`.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('run_lab_move_batch', '{"operation":"run_lab_move_batch","rpc":"run_lab_move_batch","label":"Save the next batch of a lab move","description":"Saves the next items of a running move in one short transaction. The background runner does this by itself; call it to drive a move from a script or pipeline instead. Returns `{ done, failed, remaining, status }`. For owners and admins. A token acts as the person it belongs to. Sends `lab_move.progress` about every 2,000 items and `lab_move.finished` at the end.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false},{"name":"p_limit","type":"integer","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('stop_lab_move', '{"operation":"stop_lab_move","rpc":"stop_lab_move","label":"Stop a lab move","description":"Stops a running move after its current batch. What was saved stays; `start_lab_move` carries on from there and `undo_lab_move` takes it back. For owners and admins. A token acts as the person it belongs to.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('undo_lab_move', '{"operation":"undo_lab_move","rpc":"undo_lab_move","label":"Undo a lab move","description":"Starts taking the move back: the move becomes `undoing` and the background runner archives its items in short batches, newest first, so others keep working. Each item nobody has changed or used since is archived, its box position freed and its old ID taken off, so a later move can bring it in again. Nothing is deleted: each item keeps its audit history. An item someone changed, or that other work links to, is kept and listed with the reason in `get_lab_move`, and a project with kept work in it stays. Returns `{ status, items }`; `get_lab_move` shows `undone` when it has finished. For owners and admins. A token acts as the person it belongs to. Sends `lab_move.undone` when it finishes.","arguments":[{"name":"p_move_id","type":"uuid","required":true,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('get_lab_move', '{"operation":"get_lab_move","rpc":"get_lab_move","label":"See how a lab move is going","description":"Returns the move with `status` (`draft`, `running`, `stopped`, `done` or `undone`), `counts` per kind (`total`, `done`, `failed`, `pending`, `undone`, `kept`), up to 500 `failed` items with their `error`, and up to 500 `kept` items. For owners and admins. A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_move_id","type":"uuid","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('lab_move_already_in', '{"operation":"lab_move_already_in","rpc":"lab_move_already_in","label":"What is already moved in","description":"Returns `[{ key, target }]`: what a new move''s rows may already be. `key` is `<kind>:id:<old id>` for anything an earlier move saved with an old ID; `<kind>:name:<name>` for a project, sample, material or registry entry without one that an earlier move from the same `p_source` saved; and `people:email:<email>` or `people:name:<name>` for a member or a person an earlier move named. Values are in lower case with spaces for dashes and underscores. `target` is `{ kind: \"existing\", id, label }` or, for a person without an account, `{ kind: \"former-member\", label }`. A key with more than one target can''t be told apart, so the check asks. For owners and admins. A token acts as the person it belongs to. Changes nothing.","arguments":[{"name":"p_source","type":"text","required":false,"nullable":true},{"name":"p_kinds","type":"text[]","required":false,"nullable":true}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
