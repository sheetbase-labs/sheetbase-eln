-- A record's quantity and low-stock level can't be below zero, however it was
-- registered or edited (the form, the API, an import or the assistant). Receive
-- and use already refuse a non-positive amount; this closes the same gap on the
-- amount a sample starts with. Rows already stored are left alone: only a value
-- that is new or changed is checked.

CREATE FUNCTION internal.guard_record_quantities() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
DECLARE
  v_key text;
  v_value jsonb;
BEGIN
  FOREACH v_key IN ARRAY ARRAY['quantity', 'lowStockThreshold'] LOOP
    v_value := NEW.properties -> v_key;
    IF v_value IS NOT NULL
       AND jsonb_typeof(v_value) = 'number'
       AND (v_value #>> '{}')::numeric < 0
       AND (TG_OP = 'INSERT' OR OLD.properties -> v_key IS DISTINCT FROM v_value) THEN
      RAISE EXCEPTION '% must not be below zero', v_key USING ERRCODE = 'SB006';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.guard_record_quantities() OWNER TO migrator;
--> statement-breakpoint
CREATE TRIGGER records_guard_quantities BEFORE INSERT OR UPDATE OF properties ON api.records FOR EACH ROW EXECUTE FUNCTION internal.guard_record_quantities();
