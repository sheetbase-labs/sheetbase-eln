-- Numbered IDs past 9,999.
--
-- IDs are a prefix and a number padded to four digits, such as SMP-0042, and
-- the labels of numbered things (plate runs, worklists, orders, shipments...)
-- are made the same way. lpad() also cuts a longer string down to that width,
-- so number 10000 became SMP-1000 again: a lab past 9,999 samples got repeated
-- IDs, a save in a project that already had that ID failed, and labels of
-- numbered things showed the wrong number.
--
-- 1. One shared place pads a number, to at least the width and never cut, and
--    every database function that padded a number itself now calls it. A
--    check (tests/db/ids-past-9999.test.ts) fails when a function pads on its
--    own again.
-- 2. A record ID is now refused when another record in the same lab already
--    has it. Records already sharing an ID on an install are left exactly as
--    they are (nothing is renamed and the upgrade doesn't fail); they are
--    counted in the upgrade log, and only a new record or a changed ID is
--    checked.
-- 3. `identifier_sort` on a record sorts IDs by their number, so SMP-10000
--    comes after SMP-9999 and not between SMP-1000 and SMP-1001.
CREATE FUNCTION internal.pad_number(p_number bigint, p_width integer DEFAULT 4)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  SELECT lpad(p_number::text, greatest(coalesce(p_width, 4), length(p_number::text)), '0')
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.pad_number(bigint, integer) OWNER TO migrator;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.pad_number(bigint, integer) TO authenticated, api_client;
--> statement-breakpoint
DO $$
DECLARE
  f record;
  v_def text;
  v_new text;
  v_count integer := 0;
BEGIN
  FOR f IN
    SELECT p.oid
      FROM pg_proc p
     WHERE p.pronamespace IN ('api'::regnamespace, 'internal'::regnamespace)
       AND p.prokind IN ('f', 'p')
       AND p.proname <> 'pad_number'
       AND p.prosrc ~ 'lpad\(\s*[\w.]+::text\s*,\s*\w+\s*,\s*''0''\s*\)'
  LOOP
    v_def := pg_get_functiondef(f.oid);
    v_new := regexp_replace(v_def,
      'lpad\(\s*([\w.]+)::text\s*,\s*(\w+)\s*,\s*''0''\s*\)',
      'internal.pad_number(\1, \2)', 'g');
    EXECUTE v_new;
    v_count := v_count + 1;
  END LOOP;
  -- The instrument model change works out the next INS- number inline.
  SELECT p.oid INTO f FROM pg_proc p
   WHERE p.pronamespace = 'api'::regnamespace AND p.proname = 'set_model_type'
     AND p.prosrc LIKE '%''INS-'' || lpad((%';
  IF FOUND THEN
    v_def := pg_get_functiondef(f.oid);
    v_new := regexp_replace(v_def,
      '''INS-'' \|\| lpad\(\((.*?)\)::text, 4, ''0''\)',
      '''INS-'' || internal.pad_number((\1)::bigint, 4)', 's');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'set_model_type: padding not found';
    END IF;
    EXECUTE v_new;
    v_count := v_count + 1;
  END IF;
  RAISE NOTICE 'numbered IDs: % functions now pad through internal.pad_number', v_count;
END $$;
--> statement-breakpoint

-- Sort key for a record ID: the trailing number padded far enough that text
-- order is number order.
CREATE FUNCTION internal.identifier_sort_key(p_identifier text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN p_identifier ~ '[0-9]+$' THEN
      regexp_replace(p_identifier, '[0-9]+$', '')
        || lpad(substring(p_identifier FROM '([0-9]+)$'), greatest(12, length(substring(p_identifier FROM '([0-9]+)$'))), '0')
    ELSE p_identifier
  END
$function$;
--> statement-breakpoint
ALTER FUNCTION internal.identifier_sort_key(text) OWNER TO migrator;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.identifier_sort_key(text) TO authenticated, api_client;
--> statement-breakpoint
-- `identifier_sort` on a record, for ordering through the API:
-- `/records?order=identifier_sort.asc`.
CREATE FUNCTION api.identifier_sort(api.records) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT internal.identifier_sort_key($1.identifier)
$$;
--> statement-breakpoint
ALTER FUNCTION api.identifier_sort(api.records) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.identifier_sort(api.records) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.identifier_sort(api.records) TO authenticated, api_client;
--> statement-breakpoint
CREATE INDEX idx_records_workspace_identifier ON api.records (workspace_id, identifier);
--> statement-breakpoint
CREATE INDEX idx_records_workspace_identifier_sort ON api.records (workspace_id, internal.identifier_sort_key(identifier));
--> statement-breakpoint

-- Refuse a record ID that another record in the same lab already has. Two
-- saves of the same new ID at once queue on a lock for that ID's bucket, so
-- the second sees the first.
CREATE FUNCTION internal.records_identifier_unique()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF NEW.identifier IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.identifier IS NOT DISTINCT FROM OLD.identifier
     AND NEW.workspace_id IS NOT DISTINCT FROM OLD.workspace_id THEN
    RETURN NEW;
  END IF;
  -- One of 256 locks, not one per ID: a bulk insert of thousands of records
  -- would otherwise run out of lock slots.
  PERFORM pg_advisory_xact_lock(7337, hashtext(NEW.workspace_id::text || ':' || NEW.identifier) & 255);
  IF EXISTS (SELECT 1 FROM api.records r
              WHERE r.workspace_id = NEW.workspace_id AND r.identifier = NEW.identifier AND r.id <> NEW.id) THEN
    RAISE EXCEPTION 'record ID % is already used in this lab', NEW.identifier
      USING ERRCODE = '23505', CONSTRAINT = 'records_identifier_unique_in_workspace';
  END IF;
  RETURN NEW;
END $function$;
--> statement-breakpoint
ALTER FUNCTION internal.records_identifier_unique() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.records_identifier_unique() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER trg_records_identifier_unique
  BEFORE INSERT OR UPDATE OF identifier, workspace_id ON api.records
  FOR EACH ROW EXECUTE FUNCTION internal.records_identifier_unique();
--> statement-breakpoint
DO $$
DECLARE
  v_shared integer;
BEGIN
  SELECT count(*) INTO v_shared
    FROM (SELECT 1 FROM api.records WHERE identifier IS NOT NULL
           GROUP BY workspace_id, identifier HAVING count(*) > 1) d;
  IF v_shared > 0 THEN
    RAISE NOTICE 'numbered IDs: % record IDs are already shared by more than one record in a lab; they are left as they are', v_shared;
  END IF;
END $$;
