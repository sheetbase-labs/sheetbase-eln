-- Analyses pinned to a dataset version need their stored numbers before signing too.
CREATE OR REPLACE FUNCTION internal.revision_missing_analysis_numbers(p_revision uuid) RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT array_agg((b->>'id')::uuid)
    FROM api.revisions r,
         jsonb_array_elements(coalesce(r.canonical_snapshot->'blocks', '[]'::jsonb)) b
   WHERE r.id = p_revision
     AND b->>'type' = 'analysis'
     AND (
       jsonb_typeof(b->'payload'->'definitionSnapshot') = 'object'
       OR (
         jsonb_typeof(b->'payload'->'frozen') = 'object'
         AND coalesce(b->'payload'->'frozen'->'definition'->>'kind', '') <> 'chart'
       )
     )
     AND NOT EXISTS (
       SELECT 1 FROM api.revision_analysis_results x
        WHERE x.revision_id = r.id AND x.block_id = (b->>'id')::uuid
     );
$$;
