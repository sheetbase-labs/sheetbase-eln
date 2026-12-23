-- More places a plugin can add to: buttons on a record page (record-actions),
-- actions on a notebook block (block-actions), commands in the notebook's slash
-- menu (slash-commands), and notes the assistant reads (assistant-knowledge).
--
-- Each has its own switch for an administrator, and this migration teaches the
-- database's own manifest check the new shapes, so a direct-SQL install is held
-- to what the TypeScript check holds it to (src/lib/extensions/places.ts).
--
-- The three that run code only ever run it in the Python runner, like a row
-- action. The notes are plain text and never run anything.
--
-- Written to add its names next to 'notification-channels' wherever that list
-- appears, and to skip a list that already has them, so it does not depend on
-- which plugin migration came last.

DO $$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.extensions'::regclass AND conname = 'chk_extensions_disabled_points';
  IF v_def IS NULL OR position('''notification-channels''::text' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_extensions_disabled_points';
  END IF;
  IF position('''record-actions''' IN v_def) = 0 THEN
    EXECUTE 'ALTER TABLE api.extensions DROP CONSTRAINT chk_extensions_disabled_points';
    EXECUTE 'ALTER TABLE api.extensions ADD CONSTRAINT chk_extensions_disabled_points '
      || replace(v_def, '''notification-channels''::text',
           '''notification-channels''::text, ''record-actions''::text, ''block-actions''::text, ''slash-commands''::text, ''assistant-knowledge''::text');
  END IF;
END $$;
--> statement-breakpoint

DO $$
DECLARE
  v_sig regprocedure := 'api.set_extension_point_enabled(uuid, uuid, text, boolean)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_old constant text := $q$'notification-channels'$q$;
  v_new constant text := $q$'notification-channels', 'record-actions', 'block-actions', 'slash-commands', 'assistant-knowledge'$q$;
BEGIN
  IF position('''record-actions''' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'unexpected shape for api.set_extension_point_enabled';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END $$;
--> statement-breakpoint

DO $$
DECLARE
  v_sig regprocedure := 'internal.validate_extension_manifest(jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_old constant text := $q$'notification-channels'$q$;
  v_new constant text := $q$'notification-channels', 'record-actions', 'block-actions', 'slash-commands', 'assistant-knowledge'$q$;
BEGIN
  IF position('''record-actions''' IN v_def) = 0 THEN
    IF position(v_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'unexpected shape for internal.validate_extension_manifest';
    END IF;
    EXECUTE replace(v_def, v_old, v_new);
  END IF;
END $$;
--> statement-breakpoint

DO $$
DECLARE
  v_sig regprocedure := 'internal.validate_extension_hook_points(jsonb)'::regprocedure;
  v_def text := pg_get_functiondef(v_sig);
  v_loop_old constant text := $q$'report-sections'] LOOP$q$;
  v_loop_new constant text := $q$'report-sections', 'record-actions', 'block-actions', 'slash-commands', 'assistant-knowledge'] LOOP$q$;
  v_desc_old constant text := $q$v_point IN ('blocks', 'row-actions') AND (v_entry ? 'description') IS DISTINCT FROM true$q$;
  v_desc_new constant text := $q$v_point IN ('blocks', 'row-actions', 'record-actions', 'block-actions', 'slash-commands', 'assistant-knowledge') AND (v_entry ? 'description') IS DISTINCT FROM true$q$;
  v_run_old constant text := $q$v_point IN ('columns', 'row-actions')
             AND NOT coalesce(internal.extension_runner_ok(v_entry->'runner'), false)$q$;
  v_run_new constant text := $q$v_point IN ('columns', 'row-actions', 'record-actions', 'block-actions', 'slash-commands')
             AND NOT coalesce(internal.extension_runner_ok(v_entry->'runner'), false)$q$;
  v_end_old constant text := $q$OR (v_entry->>'size') NOT IN ('normal', 'wide'))))) THEN$q$;
  v_end_new constant text := $q$OR (v_entry->>'size') NOT IN ('normal', 'wide')))))
         OR (v_point IN ('record-actions', 'block-actions', 'slash-commands', 'assistant-knowledge')
             AND ((v_entry ? 'icon')
                  AND (v_point = 'assistant-knowledge'
                       OR jsonb_typeof(v_entry->'icon') IS DISTINCT FROM 'string'
                       OR (v_entry->>'icon') !~ '^[a-z][a-z0-9-]{0,39}$')))
         OR (v_point IN ('record-actions', 'assistant-knowledge')
             AND (v_entry ? 'kinds')
             AND (jsonb_typeof(v_entry->'kinds') IS DISTINCT FROM 'array'
                  OR jsonb_array_length(v_entry->'kinds') NOT BETWEEN 1 AND 25
                  OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_entry->'kinds') k
                              WHERE jsonb_typeof(k) <> 'string'
                                 OR (k #>> '{}') !~ '^[a-z][a-z0-9_-]{0,63}$')))
         OR (v_point = 'block-actions'
             AND (v_entry ? 'blocks')
             AND (jsonb_typeof(v_entry->'blocks') IS DISTINCT FROM 'array'
                  OR jsonb_array_length(v_entry->'blocks') NOT BETWEEN 1 AND 25
                  OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_entry->'blocks') b
                              WHERE jsonb_typeof(b) <> 'string'
                                 OR (b #>> '{}') !~ '^[a-z][a-z0-9_:/-]{0,80}$')))
         OR (v_point = 'slash-commands'
             AND (v_entry ? 'keywords')
             AND (jsonb_typeof(v_entry->'keywords') IS DISTINCT FROM 'array'
                  OR jsonb_array_length(v_entry->'keywords') NOT BETWEEN 1 AND 8
                  OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_entry->'keywords') w
                              WHERE jsonb_typeof(w) <> 'string'
                                 OR (w #>> '{}') !~ '^[a-z0-9][a-z0-9 -]{0,29}$')))
         OR (v_point = 'assistant-knowledge'
             AND (jsonb_typeof(v_entry->'text') IS DISTINCT FROM 'string'
                  OR length(btrim(v_entry->>'text')) NOT BETWEEN 1 AND 4000
                  OR jsonb_array_length(v_list) > 12))
         OR (v_point = 'record-actions'
             AND (v_entry - ARRAY['id','title','description','kinds','icon','runner']) <> '{}'::jsonb)
         OR (v_point = 'block-actions'
             AND (v_entry - ARRAY['id','title','description','blocks','icon','runner']) <> '{}'::jsonb)
         OR (v_point = 'slash-commands'
             AND (v_entry - ARRAY['id','title','description','keywords','icon','runner']) <> '{}'::jsonb)
         OR (v_point = 'assistant-knowledge'
             AND (v_entry - ARRAY['id','title','description','text','kinds']) <> '{}'::jsonb) THEN$q$;
BEGIN
  IF position('''record-actions''' IN v_def) = 0 THEN
    IF position(v_loop_old IN v_def) = 0 OR position(v_desc_old IN v_def) = 0
       OR position(v_run_old IN v_def) = 0 OR position(v_end_old IN v_def) = 0 THEN
      RAISE EXCEPTION 'unexpected shape for internal.validate_extension_hook_points';
    END IF;
    EXECUTE replace(replace(replace(replace(v_def, v_loop_old, v_loop_new), v_desc_old, v_desc_new), v_run_old, v_run_new), v_end_old, v_end_new);
  END IF;
END $$;
