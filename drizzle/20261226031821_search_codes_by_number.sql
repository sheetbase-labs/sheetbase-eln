-- PostgreSQL reads the number in "L-54988" as minus 54988, so searching for
-- 54988 missed a lot, catalogue or batch number written in a record's fields, a
-- notebook, a comment or a sheet cell. A number of three or more digits now
-- matches either way. Shorter ones stay as they were: "12" would otherwise find
-- every date in December.

CREATE OR REPLACE FUNCTION internal.search_tsquery(p_text text) RETURNS tsquery
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_text text := btrim(coalesce(p_text, ''));
  v_q tsquery;
  v_last text;
  v_prefix tsquery;
  v_number text;
  v_ending text;
BEGIN
  v_q := websearch_to_tsquery('english', v_text);
  IF numnode(v_q) = 0 THEN RETURN v_q; END IF;
  v_last := substring(v_text from '(?:^|\s)([[:alnum:]]{2,})$');
  IF v_last IS NOT NULL AND lower(v_last) <> 'or' THEN
    v_prefix := to_tsquery('english', quote_literal(v_last) || ':*');
    IF numnode(v_prefix) > 0 THEN
      v_q := ts_rewrite(v_q, to_tsquery('english', quote_literal(v_last)), v_prefix);
    END IF;
  END IF;
  FOR v_number IN SELECT DISTINCT m[1] FROM regexp_matches(v_text, '\m([0-9]{3,})\M', 'g') m LOOP
    -- The number being typed was made a prefix above, so it is one here too.
    v_ending := CASE WHEN v_number = v_last THEN ':*' ELSE '' END;
    v_q := ts_rewrite(v_q, (quote_literal(v_number) || v_ending)::tsquery,
      (quote_literal(v_number) || v_ending || ' | ' || quote_literal('-' || v_number) || v_ending)::tsquery);
  END LOOP;
  RETURN v_q;
END;
$$;
--> statement-breakpoint

-- The words around a match. A match on the number of a code starts at its
-- hyphen, which read as "-54988"; the snippet shows and marks the whole code.
CREATE FUNCTION internal.search_snippet(p_text text, p_tsq tsquery) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_snippet text := ts_headline('english', p_text, p_tsq, 'MaxWords=30,MinWords=10,ShortWord=3');
  v_number text := substring(v_snippet from '^<b>(-[0-9]+)</b>');
BEGIN
  IF v_number IS NOT NULL THEN
    v_snippet := coalesce(substring(p_text from '([[:alnum:]]+(?:-[[:alnum:]]+)*)' || v_number || '\M'), '') || v_snippet;
  END IF;
  RETURN regexp_replace(v_snippet, '([[:alnum:]]+(?:-[[:alnum:]]+)*)<b>(-[0-9]+)</b>', '<b>\1\2</b>', 'g');
END;
$$;
--> statement-breakpoint
ALTER FUNCTION internal.search_snippet(text, tsquery) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.search_snippet(text, tsquery) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.search_snippet(text, tsquery) TO authenticated, api_client;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION internal.search_embedded_file_hit(p_record_id uuid, p_tsq tsquery)
    RETURNS TABLE (block_id uuid, file_name text, context text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  SELECT b.id,
         coalesce(nullif(fo.display_name, ''), b.payload ->> 'displayName'),
         internal.search_snippet(left(fo.extracted_text, 100000), p_tsq)
    FROM api.blocks b
    JOIN api.records fr
      ON fr.id = internal.search_uuid(b.payload ->> 'fileRecordId') AND fr.deleted_at IS NULL
    CROSS JOIN LATERAL (
      SELECT f.display_name, f.extracted_text
        FROM api.file_objects f
       WHERE f.record_id = fr.id AND f.deleted_at IS NULL
         AND internal.search_scope_ok(p_record_id, fr.project_id)
       ORDER BY (f.version = internal.search_int(b.payload ->> 'fileVersion')) DESC NULLS LAST,
                f.version DESC
       LIMIT 1
    ) fo
   WHERE b.record_id = p_record_id AND b.type = 'file'
     AND to_tsvector('english', left(coalesce(fo.extracted_text, ''), 100000)) @@ p_tsq
   ORDER BY ts_rank(to_tsvector('english', left(fo.extracted_text, 100000)), p_tsq) DESC, b."order"
   LIMIT 1
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION api.search(
    p_query text DEFAULT ''::text, p_project_id uuid DEFAULT NULL::uuid,
    p_kind text DEFAULT NULL::text, p_status text DEFAULT NULL::text,
    p_owner_id text DEFAULT NULL::text, p_date_from timestamptz DEFAULT NULL::timestamptz,
    p_date_to timestamptz DEFAULT NULL::timestamptz, p_limit integer DEFAULT 20,
    p_offset integer DEFAULT 0, p_result_type text DEFAULT NULL::text,
    p_include_archived boolean DEFAULT true, p_filter jsonb DEFAULT NULL::jsonb,
    p_sort text DEFAULT 'relevance'::text)
  RETURNS TABLE (result_type text, record_id uuid, kind text, identifier text, title text,
    status text, project_id uuid, archived boolean, created_by_user_id text,
    created_at timestamptz, updated_at timestamptz, matched_context text, matched_field text,
    rank real, deep_link text, total_count bigint, parent_title text, fields jsonb,
    matched_block_id uuid, matched_file_name text)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
DECLARE
  v_parsed record;
  v_has_text boolean;
  v_has_query boolean;
  v_limit integer;
  v_offset integer;
  v_sort text;
  v_ids text[];
BEGIN
  v_sort := coalesce(nullif(btrim(p_sort), ''), 'relevance');
  IF v_sort NOT IN ('relevance', 'updated', 'created') THEN
    RAISE EXCEPTION 'invalid sort %', v_sort USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_parsed FROM internal.search_parse_query(p_query);
  v_has_text := numnode(v_parsed.tsq) > 0;
  v_has_query := v_has_text OR cardinality(v_parsed.id_tokens) > 0;
  v_ids := (SELECT coalesce(array_agg(lower(t)), ARRAY[]::text[]) FROM unnest(v_parsed.id_tokens) t);

  v_limit := coalesce(p_limit, 20);
  IF v_limit < 1 THEN v_limit := 20; END IF;
  IF v_limit > 100 THEN v_limit := 100; END IF;
  v_offset := coalesce(p_offset, 0);
  IF v_offset < 0 THEN v_offset := 0; END IF;

  RETURN QUERY
  WITH m AS (
    SELECT * FROM internal.search_matches(p_query, p_filter, p_project_id, p_kind, p_status,
      p_owner_id, p_date_from, p_date_to, p_result_type, p_include_archived)
  ),
  page AS (
    SELECT m.*, count(*) OVER () AS total
      FROM m
     ORDER BY
       CASE WHEN v_sort = 'relevance' AND v_has_query THEN m.rank END DESC NULLS LAST,
       CASE WHEN v_sort = 'created' THEN m.created_at END DESC NULLS LAST,
       m.updated_at DESC NULLS LAST,
       m.record_id
     LIMIT v_limit OFFSET v_offset
  )
  SELECT
    pg.result_type,
    pg.record_id,
    pg.kind,
    d.identifier,
    d.title,
    d.status,
    d.project_id,
    d.archived,
    coalesce(d.owner_user_id, ''),
    d.created_at,
    d.updated_at,
    CASE
      WHEN NOT v_has_query THEN left(d.title || ' — ' || d.identifier, 120)
      WHEN pg.cell_text IS NOT NULL THEN
        internal.search_snippet(left(pg.cell_text || ' ' || coalesce(pg.cell_label, ''), 20000),
          v_parsed.tsq)
      WHEN fh.block_id IS NOT NULL THEN fh.context
      ELSE
        internal.search_snippet(
          left(d.title || ' — ' || d.identifier || ' — ' || d.body, 30000),
          v_parsed.tsq)
    END,
    -- A file whose text matches is reported as its contents, even when its name also matches.
    CASE
      WHEN NOT v_has_query THEN 'title'
      WHEN pg.cell_text IS NOT NULL THEN 'cell_value'
      WHEN fh.block_id IS NOT NULL THEN 'embedded_file'
      WHEN pg.in_text AND d.object_type = 'comment' THEN 'comment_body'
      WHEN pg.in_text THEN 'block_text'
      WHEN v_has_text AND d.object_type = 'file'
        AND ts_filter(d.tsv, '{d}') @@ v_parsed.tsq THEN 'file_contents'
      WHEN v_has_text AND to_tsvector('english', d.title) @@ v_parsed.tsq THEN 'title'
      WHEN (v_has_text AND to_tsvector('english', d.identifier) @@ v_parsed.tsq)
        OR lower(d.identifier) = ANY (v_ids) THEN 'identifier'
      WHEN v_has_text AND d.object_type IN ('record', 'file')
        AND to_tsvector('english', d.kind) @@ v_parsed.tsq THEN 'kind'
      WHEN v_has_text AND to_tsvector('english', d.status) @@ v_parsed.tsq THEN 'status'
      WHEN v_has_text AND to_tsvector('english', array_to_string(d.tags, ' ')) @@ v_parsed.tsq THEN 'tags'
      WHEN v_has_text AND d.head_tsv @@ v_parsed.tsq THEN
        CASE d.object_type WHEN 'record' THEN 'relationship' WHEN 'file' THEN 'file_metadata' ELSE 'title' END
      WHEN NOT v_has_text THEN 'identifier'
      WHEN d.object_type = 'file' THEN 'file_contents'
      ELSE 'description'
    END,
    pg.rank,
    CASE
      WHEN pg.result_type = 'dataset_row' THEN '/datasets?dataset=' || pg.record_id::text
      WHEN pg.result_type = 'sheet_row' THEN '/sheets/' || pg.record_id::text
      ELSE d.deep_link
    END,
    pg.total,
    par.title,
    d.fields,
    fh.block_id,
    fh.file_name
  FROM page pg
  JOIN api.search_documents d ON d.object_type = pg.doc_type AND d.object_id = pg.record_id
  -- A notebook found by the text of a file it embeds: which file, in which block.
  LEFT JOIN LATERAL (
    SELECT * FROM internal.search_embedded_file_hit(pg.record_id, v_parsed.tsq)
     WHERE pg.in_text AND pg.doc_type = 'record' AND v_has_text
  ) fh ON true
  LEFT JOIN api.search_documents par ON par.object_type = d.parent_type AND par.object_id = d.parent_id
  ORDER BY
    CASE WHEN v_sort = 'relevance' AND v_has_query THEN pg.rank END DESC NULLS LAST,
    CASE WHEN v_sort = 'created' THEN pg.created_at END DESC NULLS LAST,
    pg.updated_at DESC NULLS LAST,
    pg.record_id;
END;
$$;
