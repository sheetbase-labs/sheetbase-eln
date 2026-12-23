-- The numbers an analysis gave over a frozen sheet, written once by the server
-- at submission, so a signed review shows what was signed even if the fitting
-- code later changes. Rows are never edited or removed.
CREATE TABLE api.revision_analysis_results (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES api.workspaces(id) ON DELETE RESTRICT,
  revision_id uuid NOT NULL REFERENCES api.revisions(id) ON DELETE RESTRICT,
  block_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('computed', 'failed')),
  result jsonb,
  limits jsonb NOT NULL DEFAULT '[]'::jsonb,
  engine_version text NOT NULL,
  error text,
  added_after_submission boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_revision_analysis_results_revision_block UNIQUE (revision_id, block_id),
  CONSTRAINT chk_revision_analysis_results_outcome CHECK (
    (status = 'computed' AND result IS NOT NULL)
    OR (status = 'failed' AND error IS NOT NULL)
  )
);
--> statement-breakpoint
ALTER TABLE api.revision_analysis_results OWNER TO migrator;
--> statement-breakpoint
ALTER TABLE api.revision_analysis_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY revision_analysis_results_read ON api.revision_analysis_results FOR SELECT TO authenticated
  USING (workspace_id = api.current_workspace_id() AND api.is_workspace_member(workspace_id));
--> statement-breakpoint
CREATE POLICY set02_live_read ON api.revision_analysis_results AS RESTRICTIVE FOR SELECT TO authenticated, api_client
  USING (internal.can_access_object('revision'::text, revision_id, 'view'::text));
--> statement-breakpoint
GRANT SELECT ON TABLE api.revision_analysis_results TO authenticated, api_client;
--> statement-breakpoint
CREATE FUNCTION internal.prevent_revision_analysis_results_mutation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
BEGIN
  RAISE EXCEPTION 'recorded analysis results are immutable' USING ERRCODE = 'SB092';
END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.prevent_revision_analysis_results_mutation() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.prevent_revision_analysis_results_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER prevent_revision_analysis_results_mutation BEFORE DELETE OR UPDATE ON api.revision_analysis_results
  FOR EACH ROW EXECUTE FUNCTION internal.prevent_revision_analysis_results_mutation();
--> statement-breakpoint
-- Called only by the server's trusted writer role. Each result names an
-- analysis block of the revision; the first result recorded for a block stays.
CREATE FUNCTION internal.record_revision_analysis_results(p_actor text, p_revision_id uuid, p_results jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_revision api.revisions;
  v_item jsonb;
  v_inserted integer := 0;
  v_rows integer;
BEGIN
  SELECT * INTO v_revision FROM api.revisions WHERE id = p_revision_id;
  IF v_revision.id IS NULL OR p_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM api.workspace_memberships
     WHERE workspace_id = v_revision.workspace_id AND user_id = p_actor
  ) THEN
    RAISE EXCEPTION 'workspace member required' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_results) <> 'array' OR jsonb_array_length(p_results) > 200 THEN
    RAISE EXCEPTION 'invalid analysis result batch' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_results) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(v_revision.canonical_snapshot->'blocks', '[]'::jsonb)) b
       WHERE b->>'id' = v_item->>'blockId' AND b->>'type' = 'analysis'
    ) THEN
      RAISE EXCEPTION 'result names a block that is not an analysis of this revision' USING ERRCODE = '22023';
    END IF;
    INSERT INTO api.revision_analysis_results
      (workspace_id, revision_id, block_id, status, result, limits, engine_version, error, added_after_submission)
    VALUES (
      v_revision.workspace_id, v_revision.id, (v_item->>'blockId')::uuid, v_item->>'status',
      v_item->'result', coalesce(v_item->'limits', '[]'::jsonb), v_item->>'engineVersion',
      v_item->>'error', now() - v_revision.created_at > interval '10 minutes'
    )
    ON CONFLICT (revision_id, block_id) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_inserted := v_inserted + v_rows;
  END LOOP;
  RETURN v_inserted;
END
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_revision_analysis_results(p_actor text, p_revision_id uuid, p_results jsonb) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.record_revision_analysis_results(p_actor text, p_revision_id uuid, p_results jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.record_revision_analysis_results(p_actor text, p_revision_id uuid, p_results jsonb) TO formula_writer;
