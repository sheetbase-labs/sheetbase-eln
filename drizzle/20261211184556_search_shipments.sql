-- Shipments become searchable. A shipment now has its own page, so a search for
-- its SHP- number, the lab at the other end, the carrier or the tracking
-- reference finds it and opens it, like an instrument or a sample.
--
-- The index lists its object types in four places (a CHECK on the table and
-- three functions). The three functions are patched in place from their stored
-- definitions so that nothing else in them is retyped here; each patch must
-- change exactly one list or the migration stops.
ALTER TABLE api.search_documents DROP CONSTRAINT chk_search_documents_type;
--> statement-breakpoint
ALTER TABLE api.search_documents ADD CONSTRAINT chk_search_documents_type CHECK (object_type IN (
  'record', 'file', 'dataset', 'sheet', 'template', 'comment', 'project',
  'pipeline', 'analysis', 'instrument', 'instrument_run', 'booking',
  'storage_location', 'client', 'deviation', 'parser', 'person', 'shipment'));
--> statement-breakpoint

CREATE FUNCTION internal.search_docs_shipment(p_ids uuid[] DEFAULT NULL)
    RETURNS SETOF internal.search_doc_input
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT 'shipment'::text, s.id, s.workspace_id, NULL::text, NULL::uuid, s.project_id,
         'shipment'::text, s.status, s.created_by, ARRAY[]::text[],
         s.created_at, s.created_at, false, NULL::text, NULL::text,
         s.counterparty, 'SHP-' || lpad(s.number::text, 4, '0'), s.tracking_reference,
         concat_ws(E'\n', s.direction, s.carrier, s.notes, s.condition_note,
           (SELECT string_agg(concat_ws(' ', i.identifier, i.title), E'\n' ORDER BY i.position)
              FROM api.shipment_items i WHERE i.shipment_id = s.id)),
         ''::text,
         jsonb_strip_nulls(jsonb_build_object(
           'direction', s.direction, 'carrier', s.carrier,
           'tracking_reference', s.tracking_reference, 'expected_on', s.expected_on)),
         '/shipments/SHP-' || lpad(s.number::text, 4, '0')
    FROM api.shipments s
   WHERE p_ids IS NULL OR s.id = ANY (p_ids)
$$;
--> statement-breakpoint
ALTER FUNCTION internal.search_docs_shipment(uuid[]) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.search_docs_shipment(uuid[]) FROM PUBLIC;
--> statement-breakpoint

DO $$
DECLARE
  v_fn record;
  v_def text;
  v_new text;
BEGIN
  FOR v_fn IN
    SELECT p.oid, p.proname
      FROM pg_proc p
     WHERE p.pronamespace = 'internal'::regnamespace
       AND p.proname IN ('search_reindex', 'search_reindex_all', 'search_matches')
       AND pg_get_functiondef(p.oid) LIKE '%''parser'', ''person''%'
  LOOP
    v_def := pg_get_functiondef(v_fn.oid);
    v_new := replace(v_def, '''parser'', ''person''', '''parser'', ''person'', ''shipment''');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'search type list not found in %', v_fn.proname;
    END IF;
    EXECUTE v_new;
  END LOOP;

  -- All three must now list shipments.
  IF (SELECT count(*) FROM pg_proc p
       WHERE p.pronamespace = 'internal'::regnamespace
         AND p.proname IN ('search_reindex', 'search_reindex_all', 'search_matches')
         AND pg_get_functiondef(p.oid) LIKE '%''shipment''%') < 3 THEN
    RAISE EXCEPTION 'shipments were not added to every search type list';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER search_sync_ai AFTER INSERT ON api.shipments
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION internal.search_sync_trigger('id', 'shipment', '', '');
--> statement-breakpoint
CREATE TRIGGER search_sync_au AFTER UPDATE ON api.shipments
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION internal.search_sync_trigger('id', 'shipment', '', '');
--> statement-breakpoint
CREATE TRIGGER search_sync_ad AFTER DELETE ON api.shipments
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION internal.search_sync_trigger('id', 'shipment', '', '');
--> statement-breakpoint

-- A manifest line is written after its shipment, and edits to a draft rewrite
-- the lines, so the shipment is reindexed when its lines change.
CREATE FUNCTION internal.search_sync_shipment_items() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ids uuid[];
BEGIN
  BEGIN
    IF TG_OP = 'DELETE' THEN
      SELECT array_agg(DISTINCT shipment_id) INTO v_ids FROM old_rows;
    ELSE
      SELECT array_agg(DISTINCT shipment_id) INTO v_ids FROM new_rows;
    END IF;
    IF v_ids IS NOT NULL THEN
      PERFORM internal.search_reindex('shipment', v_ids);
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'search index update failed on shipment items (%): %', TG_OP, SQLERRM;
  END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION internal.search_sync_shipment_items() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.search_sync_shipment_items() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER search_sync_ai AFTER INSERT ON api.shipment_items
  REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT
  EXECUTE FUNCTION internal.search_sync_shipment_items();
--> statement-breakpoint
CREATE TRIGGER search_sync_ad AFTER DELETE ON api.shipment_items
  REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT
  EXECUTE FUNCTION internal.search_sync_shipment_items();
--> statement-breakpoint

SELECT internal.search_reindex('shipment', NULL::uuid[]);
