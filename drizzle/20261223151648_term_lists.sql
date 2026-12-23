-- Shared term lists, and one place to read what a field means.
--
-- 1. `term_lists` and `term_list_terms`: a lab-wide list of choices (species,
--    tissue, cell line ...). Each term can carry one public ontology term
--    (NCBITaxon, UBERON, CL ...) so the data keeps its meaning outside the
--    app. A choice field uses a list through its existing choices source
--    (`{kind:'vocabulary', vocabularyId:<term_lists.id>}`); a term's key is the
--    value stored in a record, so a field's own options move to a list with
--    their keys and no stored value changes.
-- 2. Six calls, for people who may edit the schema, each telling the change
--    feed.
-- 3. `list_field_meanings`: every field of every record model, dataset schema
--    and sheet definition with its description, unit (with a UCUM code),
--    shared list, terms and linked ontology terms, so the lake, SQL comments,
--    the SDK, lineage and exports all read the same thing.

CREATE TABLE api.term_lists (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    key text NOT NULL,
    label text NOT NULL,
    description text,
    lifecycle text DEFAULT 'active' NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_term_lists_key CHECK (key ~ '^[a-z][a-z0-9_-]{0,59}$'),
    CONSTRAINT chk_term_lists_label CHECK (length(btrim(label)) BETWEEN 1 AND 120),
    CONSTRAINT chk_term_lists_description CHECK (description IS NULL OR length(description) <= 1000),
    CONSTRAINT chk_term_lists_lifecycle CHECK (lifecycle IN ('active', 'archived')),
    CONSTRAINT uq_term_lists_key UNIQUE (workspace_id, key)
);
--> statement-breakpoint
ALTER TABLE api.term_lists OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.term_lists IS 'Lab-wide lists of choices a field can use. A term''s key is what a record stores.';
--> statement-breakpoint
ALTER TABLE api.term_lists ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY term_lists_select ON api.term_lists FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY term_lists_select_api_client ON api.term_lists FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.term_lists TO authenticated, api_client;
--> statement-breakpoint

CREATE TABLE api.term_list_terms (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    term_list_id uuid NOT NULL REFERENCES api.term_lists(id) ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE CASCADE,
    key text NOT NULL,
    label text NOT NULL,
    description text,
    display_order integer DEFAULT 0 NOT NULL,
    lifecycle text DEFAULT 'active' NOT NULL,
    ontology text,
    short_form text,
    iri text,
    ontology_label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_term_list_terms_key CHECK (length(key) BETWEEN 1 AND 100 AND key = btrim(key)),
    CONSTRAINT chk_term_list_terms_label CHECK (length(btrim(label)) BETWEEN 1 AND 200),
    CONSTRAINT chk_term_list_terms_description CHECK (description IS NULL OR length(description) <= 1000),
    CONSTRAINT chk_term_list_terms_lifecycle CHECK (lifecycle IN ('active', 'retired')),
    CONSTRAINT chk_term_list_terms_ontology CHECK (ontology IS NULL OR ontology ~ '^[a-z][a-z0-9_-]{0,39}$'),
    CONSTRAINT chk_term_list_terms_iri CHECK (iri IS NULL OR (iri ~ '^https?://[^\s]+$' AND length(iri) <= 500)),
    -- A term is linked to a public term as a whole: the source and the address
    -- come together, or not at all.
    CONSTRAINT chk_term_list_terms_link CHECK ((ontology IS NULL) = (iri IS NULL)),
    CONSTRAINT uq_term_list_terms_key UNIQUE (term_list_id, key)
);
--> statement-breakpoint
ALTER TABLE api.term_list_terms OWNER TO migrator;
--> statement-breakpoint
COMMENT ON TABLE api.term_list_terms IS 'The choices in a term list. `key` is the stored value; `ontology`, `short_form`, `iri` and `ontology_label` name the public term it stands for.';
--> statement-breakpoint
CREATE INDEX idx_term_list_terms_workspace ON api.term_list_terms (workspace_id, term_list_id, display_order);
--> statement-breakpoint
ALTER TABLE api.term_list_terms ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY term_list_terms_select ON api.term_list_terms FOR SELECT TO authenticated
    USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY term_list_terms_select_api_client ON api.term_list_terms FOR SELECT TO api_client
    USING (workspace_id = api.current_workspace_id());
--> statement-breakpoint
GRANT SELECT ON TABLE api.term_list_terms TO authenticated, api_client;
--> statement-breakpoint

INSERT INTO internal.webhook_event_names (name) VALUES
  ('term_list.created'), ('term_list.updated'), ('term.added'), ('term.updated')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

INSERT INTO internal.pipeline_trigger_events (name) VALUES
  ('term_list.created'), ('term_list.updated'), ('term.added'), ('term.updated')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

DO $$
DECLARE
  v_def text;
  v_name text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
    FROM pg_constraint
   WHERE conrelid = 'api.change_events'::regclass
     AND conname = 'chk_change_events_entity_type';
  IF v_def IS NULL OR position('::text]' IN v_def) = 0 THEN
    RAISE EXCEPTION 'unexpected shape for chk_change_events_entity_type';
  END IF;
  FOREACH v_name IN ARRAY ARRAY['term_list', 'term_list_term'] LOOP
    IF position(('''' || v_name || '''::text') IN v_def) = 0 THEN
      v_def := replace(v_def, '::text]', '::text, ''' || v_name || '''::text]');
    END IF;
  END LOOP;
  EXECUTE 'ALTER TABLE api.change_events DROP CONSTRAINT chk_change_events_entity_type';
  EXECUTE 'ALTER TABLE api.change_events ADD CONSTRAINT chk_change_events_entity_type ' || v_def;
END $$;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Calls
-- ---------------------------------------------------------------------------

CREATE FUNCTION api.create_term_list(p_key text, p_label text, p_description text DEFAULT NULL)
    RETURNS api.term_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_lists;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_key IS NULL OR p_key !~ '^[a-z][a-z0-9_-]{0,59}$' THEN
    RAISE EXCEPTION 'a list key is lower-case letters, digits, - and _, starting with a letter' USING ERRCODE = '22023';
  END IF;
  IF p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'a list needs a name of up to 120 characters' USING ERRCODE = '22023';
  END IF;
  INSERT INTO api.term_lists (workspace_id, key, label, description)
  VALUES (v_ws, p_key, btrim(p_label), nullif(btrim(p_description), ''))
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'term_list', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.create_term_list(text, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.create_term_list(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.create_term_list(text, text, text) TO authenticated;
--> statement-breakpoint

CREATE FUNCTION api.update_term_list(p_list_id uuid, p_label text DEFAULT NULL, p_description text DEFAULT NULL)
    RETURNS api.term_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_lists;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF p_label IS NOT NULL AND length(btrim(p_label)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'a list needs a name of up to 120 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE api.term_lists
     SET label = coalesce(nullif(btrim(p_label), ''), label),
         description = CASE WHEN p_description IS NULL THEN description ELSE nullif(btrim(p_description), '') END,
         updated_at = now()
   WHERE id = p_list_id AND workspace_id = v_ws RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'term list not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'term_list', v_row.id, 'update', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_term_list(uuid, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_term_list(uuid, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_term_list(uuid, text, text) TO authenticated;
--> statement-breakpoint

-- Archiving hides a list from new choices; fields that already use it keep it.
CREATE FUNCTION api.set_term_list_archived(p_list_id uuid, p_archived boolean DEFAULT true) RETURNS api.term_lists
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_lists;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  UPDATE api.term_lists
     SET lifecycle = CASE WHEN coalesce(p_archived, true) THEN 'archived' ELSE 'active' END, updated_at = now()
   WHERE id = p_list_id AND workspace_id = v_ws RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'term list not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'term_list', v_row.id, 'update', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('action', CASE WHEN v_row.lifecycle = 'archived' THEN 'archived' ELSE 'restored' END));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_term_list_archived(uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_term_list_archived(uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_term_list_archived(uuid, boolean) TO authenticated;
--> statement-breakpoint

-- A term links to a public term as a whole: source, address and label.
CREATE FUNCTION internal.term_link_valid(p_ontology text, p_iri text, p_label text) RETURNS void
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
BEGIN
  IF p_ontology IS NULL AND p_iri IS NULL THEN
    RETURN;
  END IF;
  IF p_ontology IS NULL OR p_iri IS NULL THEN
    RAISE EXCEPTION 'a public term needs both its source (such as ncbitaxon) and its address' USING ERRCODE = '22023';
  END IF;
  IF p_ontology !~ '^[a-z][a-z0-9_-]{0,39}$' THEN
    RAISE EXCEPTION 'a source is a short lower-case id such as ncbitaxon or uberon' USING ERRCODE = '22023';
  END IF;
  IF p_iri !~ '^https?://[^\s]+$' OR length(p_iri) > 500 THEN
    RAISE EXCEPTION 'a public term''s address is a web address' USING ERRCODE = '22023';
  END IF;
  IF p_label IS NOT NULL AND length(btrim(p_label)) > 300 THEN
    RAISE EXCEPTION 'a public term''s name is up to 300 characters' USING ERRCODE = '22023';
  END IF;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.term_link_valid(text, text, text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.term_link_valid(text, text, text) FROM PUBLIC;
--> statement-breakpoint

CREATE FUNCTION api.add_term(
    p_list_id uuid, p_key text, p_label text, p_description text DEFAULT NULL,
    p_ontology text DEFAULT NULL, p_short_form text DEFAULT NULL, p_iri text DEFAULT NULL,
    p_ontology_label text DEFAULT NULL, p_display_order integer DEFAULT NULL
) RETURNS api.term_list_terms
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_list_terms;
  v_order integer;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  IF NOT EXISTS (SELECT 1 FROM api.term_lists WHERE id = p_list_id AND workspace_id = v_ws) THEN
    RAISE EXCEPTION 'term list not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_key IS NULL OR length(p_key) NOT BETWEEN 1 AND 100 OR p_key <> btrim(p_key) THEN
    RAISE EXCEPTION 'a term key is up to 100 characters with no spaces around it' USING ERRCODE = '22023';
  END IF;
  IF p_label IS NULL OR length(btrim(p_label)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'a term needs a name of up to 200 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM internal.term_link_valid(lower(p_ontology), p_iri, p_ontology_label);
  SELECT coalesce(p_display_order, coalesce(max(display_order), -1) + 1) INTO v_order
    FROM api.term_list_terms WHERE term_list_id = p_list_id;
  INSERT INTO api.term_list_terms (term_list_id, workspace_id, key, label, description, display_order,
                                   ontology, short_form, iri, ontology_label)
  VALUES (p_list_id, v_ws, p_key, btrim(p_label), nullif(btrim(p_description), ''), v_order,
          lower(p_ontology), nullif(btrim(p_short_form), ''), btrim(p_iri), nullif(btrim(p_ontology_label), ''))
  RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'term_list_term', v_row.id, 'create', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.add_term(uuid, text, text, text, text, text, text, text, integer) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.add_term(uuid, text, text, text, text, text, text, text, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.add_term(uuid, text, text, text, text, text, text, text, integer) TO authenticated;
--> statement-breakpoint

-- The key is what records store, so it never changes. `p_clear_ontology` takes
-- the public term off.
CREATE FUNCTION api.update_term(
    p_term_id uuid, p_label text DEFAULT NULL, p_description text DEFAULT NULL,
    p_display_order integer DEFAULT NULL, p_ontology text DEFAULT NULL, p_short_form text DEFAULT NULL,
    p_iri text DEFAULT NULL, p_ontology_label text DEFAULT NULL, p_clear_ontology boolean DEFAULT false
) RETURNS api.term_list_terms
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_list_terms;
  v_ontology text;
  v_short text;
  v_iri text;
  v_olabel text;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  SELECT * INTO v_row FROM api.term_list_terms WHERE id = p_term_id AND workspace_id = v_ws FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'term not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_label IS NOT NULL AND length(btrim(p_label)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'a term needs a name of up to 200 characters' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_clear_ontology, false) THEN
    v_ontology := NULL; v_short := NULL; v_iri := NULL; v_olabel := NULL;
  ELSIF p_iri IS NOT NULL OR p_ontology IS NOT NULL THEN
    v_ontology := lower(coalesce(p_ontology, v_row.ontology));
    v_iri := btrim(coalesce(p_iri, v_row.iri));
    v_short := nullif(btrim(coalesce(p_short_form, CASE WHEN p_iri IS NULL THEN v_row.short_form END)), '');
    v_olabel := nullif(btrim(coalesce(p_ontology_label, CASE WHEN p_iri IS NULL THEN v_row.ontology_label END)), '');
  ELSE
    v_ontology := v_row.ontology; v_short := v_row.short_form; v_iri := v_row.iri; v_olabel := v_row.ontology_label;
  END IF;
  PERFORM internal.term_link_valid(v_ontology, v_iri, v_olabel);
  UPDATE api.term_list_terms
     SET label = coalesce(nullif(btrim(p_label), ''), label),
         description = CASE WHEN p_description IS NULL THEN description ELSE nullif(btrim(p_description), '') END,
         display_order = coalesce(p_display_order, display_order),
         ontology = v_ontology, short_form = v_short, iri = v_iri, ontology_label = v_olabel,
         updated_at = now()
   WHERE id = v_row.id RETURNING * INTO v_row;
  PERFORM internal.emit_change_event(v_ws, 'term_list_term', v_row.id, 'update', NULL, NULL, to_jsonb(v_row));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.update_term(uuid, text, text, integer, text, text, text, text, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.update_term(uuid, text, text, integer, text, text, text, text, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.update_term(uuid, text, text, integer, text, text, text, text, boolean) TO authenticated;
--> statement-breakpoint

-- A retired term stays valid on records that already hold it but is no longer
-- offered for new values.
CREATE FUNCTION api.set_term_retired(p_term_id uuid, p_retired boolean DEFAULT true) RETURNS api.term_list_terms
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_row api.term_list_terms;
BEGIN
  PERFORM api.require_capability(v_ws, 'schema.edit');
  UPDATE api.term_list_terms
     SET lifecycle = CASE WHEN coalesce(p_retired, true) THEN 'retired' ELSE 'active' END, updated_at = now()
   WHERE id = p_term_id AND workspace_id = v_ws RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'term not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM internal.emit_change_event(v_ws, 'term_list_term', v_row.id, 'update', NULL, NULL,
    to_jsonb(v_row) || jsonb_build_object('action', CASE WHEN v_row.lifecycle = 'retired' THEN 'retired' ELSE 'restored' END));
  RETURN v_row;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.set_term_retired(uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.set_term_retired(uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.set_term_retired(uuid, boolean) TO authenticated;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- What a field means
-- ---------------------------------------------------------------------------

-- The UCUM code of a unit, for the units the app knows. Null for a unit of a
-- lab's own, which has no public code.
CREATE FUNCTION internal.lab_unit_ucum(p_text text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT CASE u.symbol
           WHEN '°C' THEN 'Cel'
           WHEN '°F' THEN '[degF]'
           WHEN 'M' THEN 'mol/L'
           WHEN 'mM' THEN 'mmol/L'
           WHEN 'nM' THEN 'nmol/L'
           WHEN 'pM' THEN 'pmol/L'
           WHEN 'µM' THEN 'umol/L'
           WHEN 'day' THEN 'd'
           WHEN 'week' THEN 'wk'
           WHEN 'psi' THEN '[psi]'
           WHEN 'mmHg' THEN 'mm[Hg]'
           WHEN 'Torr' THEN NULL
           WHEN 'cells/mL' THEN '{cells}/mL'
           WHEN 'cells/µL' THEN '{cells}/uL'
           ELSE replace(u.symbol, 'µ', 'u')
         END
    FROM api.lab_units u
   WHERE u.symbol = internal.lab_unit_text(p_text) OR internal.lab_unit_text(p_text) = ANY (u.aliases)
   LIMIT 1
$$;
--> statement-breakpoint
ALTER FUNCTION internal.lab_unit_ucum(text) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.lab_unit_ucum(text) FROM PUBLIC;
--> statement-breakpoint

-- The terms of one shared list, as the reader gives them.
CREATE FUNCTION internal.term_list_terms_json(p_list_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'key', t.key, 'label', t.label, 'description', t.description, 'lifecycle', t.lifecycle,
           'ontology', t.ontology, 'shortForm', t.short_form, 'iri', t.iri, 'ontologyLabel', t.ontology_label)
         ORDER BY t.display_order, t.key), '[]'::jsonb)
    FROM api.term_list_terms t WHERE t.term_list_id = p_list_id
$$;
--> statement-breakpoint
ALTER FUNCTION internal.term_list_terms_json(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.term_list_terms_json(uuid) FROM PUBLIC;
--> statement-breakpoint

-- One item per field of every record model, dataset schema and sheet
-- definition: its description, unit (with a UCUM code when the app knows one),
-- shared list, terms and the public terms linked to the field itself.
CREATE FUNCTION api.list_field_meanings(p_workspace_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  result jsonb;
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id OR NOT api.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'workspace member required' USING ERRCODE = '42501';
  END IF;
  WITH raw AS (
    SELECT 'model'::text AS source, f.kind AS source_id, coalesce(k.label, f.kind) AS source_label,
           f.field_name AS field_key, f.id AS field_id, 'model_field'::text AS link_kind,
           f.label, f.description, f.logical_type,
           coalesce(f.quantity->>'storageUnit', f.quantity->>'symbol', f.unit->>'symbol') AS unit_text,
           f.quantity->>'dimension' AS quantity_text,
           f.category_source AS category,
           coalesce((SELECT jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label, 'description', NULL,
                       'lifecycle', o.lifecycle, 'ontology', NULL, 'shortForm', NULL, 'iri', NULL, 'ontologyLabel', NULL)
                       ORDER BY o.display_order, o.key)
                      FROM api.model_field_options o WHERE o.definition_id = f.id), '[]'::jsonb) AS own_terms,
           f.display_order AS ord
      FROM api.record_field_definitions f LEFT JOIN api.model_kinds k ON k.key = f.kind
     WHERE f.workspace_id = p_workspace_id AND f.lifecycle = 'active'
    UNION ALL
    SELECT 'schema', s.id::text, s.name, f.key, f.field_id, 'schema_field',
           f.label, f.description, f.logical_type,
           coalesce(f.quantity->>'storageUnit', f.quantity->>'symbol'),
           f.quantity->>'dimension',
           f.category,
           coalesce((SELECT jsonb_agg(jsonb_build_object('key', o->>'key', 'label', o->>'label', 'description', NULL,
                       'lifecycle', coalesce(o->>'lifecycle', 'active'), 'ontology', NULL, 'shortForm', NULL,
                       'iri', NULL, 'ontologyLabel', NULL) ORDER BY (o->>'displayOrder')::numeric NULLS LAST, o->>'key')
                      FROM jsonb_array_elements(coalesce(f.category->'options', '[]'::jsonb)) o), '[]'::jsonb),
           f.display_order
      FROM api.dataset_schema_version_fields f
      JOIN api.dataset_schema_versions v ON v.id = f.schema_version_id
      JOIN api.dataset_schema_definitions s ON s.id = v.schema_id
     WHERE s.workspace_id = p_workspace_id AND f.lifecycle = 'active'
       AND v.version = (SELECT max(v2.version) FROM api.dataset_schema_versions v2 WHERE v2.schema_id = s.id)
    UNION ALL
    SELECT 'definition', d.id::text, d.name, c.value->'field'->>'key', (c.value->>'id')::uuid, 'definition_field',
           c.value->'field'->>'label', c.value->'field'->>'description', c.value->'field'->>'logicalType',
           coalesce(c.value->'field'->'quantity'->>'storageUnit', c.value->'field'->'quantity'->>'symbol'),
           c.value->'field'->'quantity'->>'dimension',
           CASE WHEN jsonb_typeof(c.value->'field'->'category') = 'object' THEN c.value->'field'->'category' END,
           coalesce((SELECT jsonb_agg(jsonb_build_object('key', o->>'key', 'label', o->>'label', 'description', NULL,
                       'lifecycle', coalesce(o->>'lifecycle', 'active'), 'ontology', NULL, 'shortForm', NULL,
                       'iri', NULL, 'ontologyLabel', NULL) ORDER BY o->>'key')
                      FROM jsonb_array_elements(coalesce(c.value->'field'->'category'->'options', '[]'::jsonb)) o), '[]'::jsonb),
           c.ordinality::integer
      FROM api.sheet_definition_versions v
      JOIN api.sheet_definitions d ON d.id = v.definition_id
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(v.configuration->'columns', '[]'::jsonb)) WITH ORDINALITY c(value, ordinality)
     WHERE d.workspace_id = p_workspace_id AND d.lifecycle = 'active'
       AND v.version = (SELECT max(v2.version) FROM api.sheet_definition_versions v2 WHERE v2.definition_id = d.id)
       AND c.value->'field'->>'key' IS NOT NULL
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'source', r.source,
      'sourceId', r.source_id,
      'sourceLabel', r.source_label,
      'fieldKey', r.field_key,
      'fieldId', r.field_id,
      'label', r.label,
      'description', nullif(btrim(r.description), ''),
      'logicalType', r.logical_type,
      'unit', CASE WHEN r.unit_text IS NULL THEN NULL ELSE jsonb_build_object(
                'text', r.unit_text, 'ucum', internal.lab_unit_ucum(r.unit_text), 'quantity', r.quantity_text) END,
      'termList', CASE WHEN tl.id IS NULL THEN NULL
                  ELSE jsonb_build_object('id', tl.id, 'key', tl.key, 'label', tl.label) END,
      'terms', CASE WHEN tl.id IS NOT NULL THEN internal.term_list_terms_json(tl.id)
                    WHEN r.logical_type = 'category' THEN r.own_terms ELSE '[]'::jsonb END,
      'ontology', coalesce((SELECT jsonb_agg(jsonb_build_object('ontology', a.ontology, 'iri', a.iri,
                    'label', a.label, 'shortForm', a.short_form) ORDER BY a.created_at, a.iri)
                   FROM api.ontology_annotations a
                  WHERE a.workspace_id = p_workspace_id AND a.target_kind = r.link_kind AND a.target_id = r.field_id), '[]'::jsonb)
    ) ORDER BY r.source, r.source_label, r.ord, r.field_key), '[]'::jsonb) INTO result
    FROM raw r
    LEFT JOIN api.term_lists tl
      ON tl.workspace_id = p_workspace_id
     AND r.category->>'kind' = 'vocabulary'
     AND r.category->>'vocabularyId' = tl.id::text;
  RETURN result;
END $$;
--> statement-breakpoint
ALTER FUNCTION api.list_field_meanings(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_field_meanings(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.list_field_meanings(uuid) TO authenticated, api_client;
--> statement-breakpoint

-- Every list with its terms, in one read.
CREATE FUNCTION api.list_term_lists(p_workspace_id uuid, p_include_archived boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  IF api.current_workspace_id() IS DISTINCT FROM p_workspace_id OR NOT api.is_workspace_member(p_workspace_id) THEN
    RAISE EXCEPTION 'workspace member required' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', l.id, 'key', l.key, 'label', l.label, 'description', l.description, 'lifecycle', l.lifecycle,
             'terms', internal.term_list_terms_json(l.id)) ORDER BY l.label, l.key)
      FROM api.term_lists l
     WHERE l.workspace_id = p_workspace_id AND (coalesce(p_include_archived, false) OR l.lifecycle = 'active')
  ), '[]'::jsonb);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.list_term_lists(uuid, boolean) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.list_term_lists(uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION api.list_term_lists(uuid, boolean) TO authenticated, api_client;
--> statement-breakpoint

-- Pipeline actions for the calls above.
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('create_term_list', '{"operation":"create_term_list","rpc":"create_term_list","label":"Add a shared list of terms","description":"Adds a list of choices that any field can use, such as species, tissue or cell line. `p_key` is its stable id (lower-case letters, digits, `-` and `_`, starting with a letter); `p_label` is what people see. Add its terms with `add_term`. Needs to edit the schema. Returns the list. Sends `term_list.created`.","arguments":[{"name":"p_key","type":"text","required":true,"nullable":false},{"name":"p_label","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_term_list', '{"operation":"update_term_list","rpc":"update_term_list","label":"Change a shared list","description":"Changes the name or description of a shared list. Its key stays. Leave out what stays. Needs to edit the schema. Returns the list. Sends `term_list.updated`.","arguments":[{"name":"p_list_id","type":"uuid","required":true,"nullable":false},{"name":"p_label","type":"text","required":false,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_term_list_archived', '{"operation":"set_term_list_archived","rpc":"set_term_list_archived","label":"Archive or restore a shared list","description":"Archives a list so it is no longer offered for new fields, or restores it (`p_archived` false). Fields that already use it keep it and their values stay valid. Needs to edit the schema. Returns the list. Sends `term_list.updated`.","arguments":[{"name":"p_list_id","type":"uuid","required":true,"nullable":false},{"name":"p_archived","type":"boolean","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('add_term', '{"operation":"add_term","rpc":"add_term","label":"Add a term to a shared list","description":"Adds a choice to a list. `p_key` is what records store and never changes; `p_label` is what people see. To say which public term it stands for, give `p_ontology` (a short lower-case source such as `ncbitaxon`, `uberon` or `cl`) with `p_iri` (the term’s web address) and optionally `p_short_form` (such as `NCBITaxon_9606`) and `p_ontology_label` (its name there). Source and address come together or not at all. Needs to edit the schema. Returns the term. Sends `term.added`.","arguments":[{"name":"p_list_id","type":"uuid","required":true,"nullable":false},{"name":"p_key","type":"text","required":true,"nullable":false},{"name":"p_label","type":"text","required":true,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false},{"name":"p_ontology","type":"text","required":false,"nullable":false},{"name":"p_short_form","type":"text","required":false,"nullable":false},{"name":"p_iri","type":"text","required":false,"nullable":false},{"name":"p_ontology_label","type":"text","required":false,"nullable":false},{"name":"p_display_order","type":"integer","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('update_term', '{"operation":"update_term","rpc":"update_term","label":"Change a term","description":"Changes a term’s name, description, order or its public term. Leave out what stays. Its key never changes, so stored values stay valid. Give `p_ontology` with `p_iri` to link or change the public term, or `p_clear_ontology` true to remove it. Needs to edit the schema. Returns the term. Sends `term.updated`.","arguments":[{"name":"p_term_id","type":"uuid","required":true,"nullable":false},{"name":"p_label","type":"text","required":false,"nullable":false},{"name":"p_description","type":"text","required":false,"nullable":false},{"name":"p_display_order","type":"integer","required":false,"nullable":false},{"name":"p_ontology","type":"text","required":false,"nullable":false},{"name":"p_short_form","type":"text","required":false,"nullable":false},{"name":"p_iri","type":"text","required":false,"nullable":false},{"name":"p_ontology_label","type":"text","required":false,"nullable":false},{"name":"p_clear_ontology","type":"boolean","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('set_term_retired', '{"operation":"set_term_retired","rpc":"set_term_retired","label":"Retire or restore a term","description":"Retires a term so it is no longer offered for new values, or restores it (`p_retired` false). Records that already hold it keep it. Needs to edit the schema. Returns the term. Sends `term.updated`.","arguments":[{"name":"p_term_id","type":"uuid","required":true,"nullable":false},{"name":"p_retired","type":"boolean","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('list_term_lists', '{"operation":"list_term_lists","rpc":"list_term_lists","label":"See the shared lists","description":"Every shared list as `{ id, key, label, description, lifecycle, terms }`, each term as `{ key, label, description, lifecycle, ontology, shortForm, iri, ontologyLabel }`. Archived lists are left out unless `p_include_archived` is true. Changes nothing.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"},{"name":"p_include_archived","type":"boolean","required":false,"nullable":false}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('list_field_meanings', '{"operation":"list_field_meanings","rpc":"list_field_meanings","label":"See what every field means","description":"One item per field of every record model, dataset schema and sheet definition: `{ source, sourceId, sourceLabel, fieldKey, fieldId, label, description, logicalType, unit, termList, terms, ontology }`. `unit` is `{ text, ucum, quantity }` (`ucum` is the UCUM code when the app knows one); `termList` is the shared list the field uses, if any; `terms` its choices, each with any public term; `ontology` the public terms linked to the field itself. Lakes, SQL comments, exports and the SDK read this, so a field means the same everywhere. Changes nothing.","arguments":[{"name":"p_workspace_id","type":"uuid","required":true,"nullable":false,"server":"workspace"}]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
--> statement-breakpoint
