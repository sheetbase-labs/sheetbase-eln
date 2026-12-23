-- Shared term lists on dataset and sheet columns, and a lab-set UCUM code on
-- the units a lab defines.
--
-- A dataset or sheet column keeps the choices it was published with, as
-- before, so pickers, saved values and validation are untouched. A column that
-- uses a shared list also names it (`category.vocabularyId`) and uses the
-- list's term ids as its option ids, so a stored value means the same term in
-- every version and in every place the list is used.

-- A sheet column's own choices may now name the list they came from.
DO $$
DECLARE
  def text := pg_get_functiondef('internal.validate_sheet_field_definition(jsonb,text)'::regprocedure);
  patched text;
BEGIN
  patched := replace(def,
    $a$PERFORM internal.assert_sheet_definition_object(p_field->'category',ARRAY['kind','options'],ARRAY['kind','options'],p_path||'.category');$a$,
    $b$PERFORM internal.assert_sheet_definition_object(p_field->'category',ARRAY['kind','options'],ARRAY['kind','options','vocabularyId'],p_path||'.category');
      IF p_field->'category' ? 'vocabularyId' THEN PERFORM internal.sheet_definition_uuid(p_field->'category'->>'vocabularyId',p_path||'.category.vocabularyId'); END IF;$b$);

  IF patched = def THEN
    RAISE EXCEPTION 'validate_sheet_field_definition did not contain the expected category check';
  END IF;

  EXECUTE patched;
END $$;
--> statement-breakpoint

-- A lab can give the UCUM code of a unit it defines.
ALTER TABLE api.workspace_units ADD COLUMN ucum text;
--> statement-breakpoint
ALTER TABLE api.workspace_units
  ADD CONSTRAINT chk_workspace_units_ucum CHECK (ucum IS NULL OR ucum ~ '^[^[:space:]]{1,60}$');
--> statement-breakpoint

DROP FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric);
--> statement-breakpoint
CREATE FUNCTION api.create_workspace_unit(p_symbol text, p_dimension text, p_factor numeric, p_aliases text[] DEFAULT '{}'::text[], p_divisor numeric DEFAULT 1, p_ucum text DEFAULT NULL)
 RETURNS api.workspace_units
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.workspace_units;
  v_aliases text[] := coalesce(p_aliases, '{}'::text[]);
  v_clash text;
  v_ucum text := nullif(btrim(p_ucum), '');
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_symbol IS NULL OR length(btrim(p_symbol)) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'a unit needs a symbol of up to 40 characters' USING ERRCODE = '22023';
  END IF;
  IF p_dimension IS NULL OR length(btrim(p_dimension)) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'a unit needs a kind, such as mass or volume' USING ERRCODE = '22023';
  END IF;
  IF p_factor IS NULL OR p_factor <= 0 OR p_divisor IS NULL OR p_divisor <= 0 THEN
    RAISE EXCEPTION 'the factor must be more than zero' USING ERRCODE = '22023';
  END IF;
  IF v_ucum IS NOT NULL AND v_ucum !~ '^[^[:space:]]{1,60}$' THEN
    RAISE EXCEPTION 'a UCUM code has no spaces and is up to 60 characters' USING ERRCODE = '22023';
  END IF;
  v_clash := internal.workspace_unit_spellings_free(v_ws, NULL, btrim(p_symbol) || v_aliases);
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION '% is already a unit', v_clash USING ERRCODE = '23505';
  END IF;
  INSERT INTO api.workspace_units (workspace_id, symbol, aliases, dimension, factor, divisor, ucum)
  VALUES (v_ws, btrim(p_symbol), v_aliases, btrim(p_dimension), p_factor, p_divisor, v_ucum)
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'workspace_unit', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.create_workspace_unit(text, text, numeric, text[], numeric, text) TO authenticated;
--> statement-breakpoint

DROP FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric);
--> statement-breakpoint
-- `p_ucum` left out keeps the code; an empty text clears it.
CREATE FUNCTION api.update_workspace_unit(p_unit_id uuid, p_symbol text DEFAULT NULL::text, p_dimension text DEFAULT NULL::text, p_factor numeric DEFAULT NULL::numeric, p_aliases text[] DEFAULT NULL::text[], p_divisor numeric DEFAULT NULL::numeric, p_ucum text DEFAULT NULL)
 RETURNS api.workspace_units
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.workspace_units;
  v_symbol text;
  v_aliases text[];
  v_clash text;
  v_ucum text;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_row FROM api.workspace_units WHERE id = p_unit_id AND workspace_id = v_ws FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'unit not found' USING ERRCODE = 'P0002';
  END IF;
  v_symbol := coalesce(nullif(btrim(p_symbol), ''), v_row.symbol);
  v_aliases := coalesce(p_aliases, v_row.aliases);
  IF p_factor IS NOT NULL AND p_factor <= 0 OR p_divisor IS NOT NULL AND p_divisor <= 0 THEN
    RAISE EXCEPTION 'the factor must be more than zero' USING ERRCODE = '22023';
  END IF;
  v_ucum := CASE WHEN p_ucum IS NULL THEN v_row.ucum ELSE nullif(btrim(p_ucum), '') END;
  IF v_ucum IS NOT NULL AND v_ucum !~ '^[^[:space:]]{1,60}$' THEN
    RAISE EXCEPTION 'a UCUM code has no spaces and is up to 60 characters' USING ERRCODE = '22023';
  END IF;
  v_clash := internal.workspace_unit_spellings_free(v_ws, v_row.id, v_symbol || v_aliases);
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION '% is already a unit', v_clash USING ERRCODE = '23505';
  END IF;
  UPDATE api.workspace_units
     SET symbol = v_symbol, aliases = v_aliases,
         dimension = coalesce(nullif(btrim(p_dimension), ''), dimension),
         factor = coalesce(p_factor, factor), divisor = coalesce(p_divisor, divisor),
         ucum = v_ucum, updated_at = now()
   WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'workspace_unit', v_row.id, 'update', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $function$;
--> statement-breakpoint
ALTER FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.update_workspace_unit(uuid, text, text, numeric, text[], numeric, text) TO authenticated;
--> statement-breakpoint

-- The UCUM code of a unit: the lab's own code first, then the built-in table.
CREATE FUNCTION internal.lab_unit_ucum(p_workspace_id uuid, p_text text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(
    (SELECT w.ucum FROM api.workspace_units w
      WHERE w.workspace_id = p_workspace_id AND w.ucum IS NOT NULL
        AND (w.symbol = internal.lab_unit_text(p_text) OR internal.lab_unit_text(p_text) = ANY (w.aliases))
      LIMIT 1),
    internal.lab_unit_ucum(p_text))
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_unit_ucum(uuid, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_unit_ucum(uuid, text) FROM PUBLIC;
--> statement-breakpoint

-- The field meaning reader follows the lab's UCUM codes and the list a dataset
-- or sheet column names.
DO $$
DECLARE
  def text := pg_get_functiondef('api.list_field_meanings(uuid)'::regprocedure);
  patched text;
BEGIN
  patched := replace(def, 'internal.lab_unit_ucum(r.unit_text)', 'internal.lab_unit_ucum(p_workspace_id, r.unit_text)');
  patched := replace(patched, E'AND r.category->>''kind'' = ''vocabulary''\n     AND r.category->>''vocabularyId''', E'AND r.category->>''vocabularyId''');

  IF patched = def OR patched !~ 'lab_unit_ucum\(p_workspace_id' OR position('''kind'' = ''vocabulary''' IN patched) > 0 THEN
    RAISE EXCEPTION 'list_field_meanings did not contain the expected text';
  END IF;

  EXECUTE patched;
END $$;
--> statement-breakpoint

-- Pipeline actions for the unit operations that gained a UCUM code.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_workspace_unit', '{"operation":"create_workspace_unit","rpc":"create_workspace_unit","label":"Add a unit","description":"Adds a unit the built-in table lacks, such as a `vial` or a `plate`. `p_ucum` gives its public UCUM code, if it has one. It belongs to a kind (`p_dimension`: an existing one such as `mass`, or a new one) and converts to that kind’s base as `value * p_factor / p_divisor`. Its symbol and aliases can’t be a built-in unit or another of yours. Values typed in it then convert like any other unit. Needs to edit the schema. Returns the unit. Sends `unit.created`.","arguments":[{"name":"p_symbol","type":"text","required":true,"nullable":false},{"name":"p_dimension","type":"text","required":true,"nullable":false},{"name":"p_factor","type":"numeric","required":true,"nullable":false},{"name":"p_aliases","type":"text[]","required":false,"nullable":false},{"name":"p_divisor","type":"numeric","required":false,"nullable":false},{"name":"p_ucum","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
UPDATE internal.pipeline_actions
   SET definition = jsonb_set(definition, '{arguments}', (definition->'arguments') || '[{"name":"p_ucum","type":"text","required":false,"nullable":false}]'::jsonb)
 WHERE operation IN ('create_workspace_unit', 'update_workspace_unit')
   AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(definition->'arguments') a WHERE a->>'name' = 'p_ucum');
