-- A notebook waiting for review is held still, and a signature only ever covers
-- the version that was submitted.
--
-- Before this, the author could keep editing after submitting. Approval signed
-- the submitted revision and locked the record to it, but the live blocks,
-- sheets and tables held the later, unreviewed edits.

-- The parts of a record that a review is about, taken from an envelope. Times,
-- versions and status are left out because they move without any edit.
CREATE FUNCTION internal.review_content(p_envelope jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  SELECT jsonb_build_object(
    'record', jsonb_build_object(
      'title', p_envelope#>'{record,title}',
      'properties', p_envelope#>'{record,properties}',
      'tags', p_envelope#>'{record,tags}'),
    'blocks', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', b->'id', 'type', b->'type', 'order', b->'order', 'payload', b->'payload')
        ORDER BY (b->>'order')::numeric, b->>'id')
      FROM jsonb_array_elements(coalesce(p_envelope->'blocks', '[]'::jsonb)) b), '[]'::jsonb),
    'links', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', l->'id', 'targetRecordId', l->'targetRecordId',
        'linkType', l->'linkType', 'linkMetadata', l->'linkMetadata') ORDER BY l->>'id')
      FROM jsonb_array_elements(coalesce(p_envelope->'links', '[]'::jsonb)) l), '[]'::jsonb),
    'sheets', coalesce((
      SELECT jsonb_agg(jsonb_build_object('blockId', s->'blockId', 'instanceId', s->'instanceId',
        'instanceRevision', s->'instanceRevision', 'instanceState', s->'instanceState') ORDER BY s->>'blockId')
      FROM jsonb_array_elements(coalesce(p_envelope->'sheetEvidence', '[]'::jsonb)) s), '[]'::jsonb),
    'tables', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', t->'id', 'rows', t->'rows') ORDER BY t->>'id')
      FROM jsonb_array_elements(coalesce(p_envelope->'scientificTables', '[]'::jsonb)) t), '[]'::jsonb),
    'formulas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', f->'id', 'source', f->'source_expression') ORDER BY f->>'id')
      FROM jsonb_array_elements(coalesce(p_envelope->'formulas', '[]'::jsonb)) f), '[]'::jsonb)
  )
$$;
--> statement-breakpoint
-- Which parts of the live record no longer match a submitted revision, in the
-- words a reviewer sees. Empty when it still matches.
CREATE FUNCTION internal.revision_live_differences(p_revision uuid) RETURNS text[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  r api.revisions;
  was jsonb;
  now_ jsonb;
  found text[] := ARRAY[]::text[];
  part record;
BEGIN
  SELECT * INTO r FROM api.revisions WHERE id = p_revision;
  IF r.id IS NULL THEN RETURN found; END IF;
  -- Every revision the app makes is a full envelope of its own record. A
  -- snapshot that is not one (a hand-made fixture) has nothing to compare with.
  IF r.canonical_snapshot#>>'{record,id}' IS DISTINCT FROM r.record_id::text
     OR NOT (r.canonical_snapshot ? 'sheetEvidence') THEN
    RETURN found;
  END IF;
  was := internal.review_content(r.canonical_snapshot);
  now_ := internal.review_content(internal.build_revision_envelope(r.record_id));
  FOR part IN
    SELECT k.key, k.label FROM (VALUES
      ('record', 'title or details'), ('blocks', 'notebook blocks'), ('links', 'links'),
      ('sheets', 'sheets'), ('tables', 'tables'), ('formulas', 'formulas')) AS k(key, label)
  LOOP
    IF was->part.key IS DISTINCT FROM now_->part.key THEN
      found := found || part.label;
    END IF;
  END LOOP;
  RETURN found;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.review_content(jsonb) OWNER TO migrator;
--> statement-breakpoint
ALTER FUNCTION internal.revision_live_differences(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.revision_live_differences(uuid) FROM PUBLIC;
--> statement-breakpoint
-- Records whose submitted revision is still waiting for a decision, or was
-- signed, and whose live content has since moved. Read only.
CREATE FUNCTION internal.reviewed_records_that_moved() RETURNS TABLE (
  record_id uuid, workspace_id uuid, revision_id uuid, state text, differences text[]
)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT s.record_id, s.workspace_id, s.revision_id, s.state, d.diff
  FROM api.review_submissions s
  CROSS JOIN LATERAL (SELECT internal.revision_live_differences(s.revision_id) AS diff) d
  WHERE s.state IN ('submitted', 'approved') AND cardinality(d.diff) > 0
$$;
--> statement-breakpoint
ALTER FUNCTION internal.reviewed_records_that_moved() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.reviewed_records_that_moved() FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION internal.record_in_open_review(p_record_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT EXISTS (SELECT 1 FROM api.review_submissions s WHERE s.record_id = p_record_id AND s.state = 'submitted')
$$;
--> statement-breakpoint
ALTER FUNCTION internal.record_in_open_review(uuid) OWNER TO migrator;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION internal.record_in_open_review(uuid) TO authenticated, api_client;
--> statement-breakpoint
-- Edits to what a review is about are refused while it waits for a decision,
-- for every caller: the app, the API, the assistant, co-editing. Comments,
-- suggested edits, following and handover live in other tables and carry on.
-- Withdrawing the submission, or the reviewer asking for changes, ends the hold.
CREATE FUNCTION internal.refuse_edit_in_open_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  target uuid;
BEGIN
  -- The connection that loads a lab's data and runs migrations has not dropped
  -- to a lower role. Every route a person or program takes (the app, the API,
  -- the assistant, co-editing) does, and stays under it inside functions too.
  IF current_setting('role', true) IN ('none', '') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  target := (to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END) ->> TG_ARGV[0])::uuid;
  IF target IS NOT NULL AND internal.record_in_open_review(target) THEN
    RAISE EXCEPTION 'This notebook is waiting for review, so it can''t be changed. Withdraw the submission to edit it, or wait for the reviewer''s decision.'
      USING ERRCODE = 'SB096';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
ALTER FUNCTION internal.refuse_edit_in_open_review() OWNER TO migrator;
--> statement-breakpoint
-- Only a change to what a review reads counts: a write that leaves the content
-- as it is (a re-save, a version bump) is not an edit.
CREATE TRIGGER blocks_held_in_review BEFORE INSERT OR DELETE ON api.blocks
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER blocks_changes_held_in_review BEFORE UPDATE ON api.blocks
  FOR EACH ROW WHEN (OLD.payload IS DISTINCT FROM NEW.payload OR OLD."order" IS DISTINCT FROM NEW."order" OR OLD.type IS DISTINCT FROM NEW.type OR OLD.record_id IS DISTINCT FROM NEW.record_id)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER record_links_held_in_review BEFORE INSERT OR DELETE ON api.record_links
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_edit_in_open_review('source_record_id');
--> statement-breakpoint
CREATE TRIGGER record_links_changes_held_in_review BEFORE UPDATE ON api.record_links
  FOR EACH ROW WHEN (OLD.link_metadata IS DISTINCT FROM NEW.link_metadata OR OLD.target_record_id IS DISTINCT FROM NEW.target_record_id OR OLD.link_type IS DISTINCT FROM NEW.link_type)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('source_record_id');
--> statement-breakpoint
CREATE TRIGGER formulas_held_in_review BEFORE INSERT OR DELETE ON api.formula_definitions
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER formulas_changes_held_in_review BEFORE UPDATE ON api.formula_definitions
  FOR EACH ROW WHEN (OLD.source_expression IS DISTINCT FROM NEW.source_expression OR OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER sheet_instances_held_in_review BEFORE INSERT OR DELETE ON api.sheet_instances
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_edit_in_open_review('notebook_record_id');
--> statement-breakpoint
CREATE TRIGGER sheet_instances_changes_held_in_review BEFORE UPDATE ON api.sheet_instances
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state OR OLD.name IS DISTINCT FROM NEW.name OR OLD.lifecycle IS DISTINCT FROM NEW.lifecycle)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('notebook_record_id');
--> statement-breakpoint
CREATE TRIGGER scientific_tables_held_in_review BEFORE INSERT OR DELETE ON api.scientific_tables
  FOR EACH ROW EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER scientific_tables_changes_held_in_review BEFORE UPDATE ON api.scientific_tables
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name OR OLD.lifecycle IS DISTINCT FROM NEW.lifecycle OR OLD.display_settings IS DISTINCT FROM NEW.display_settings)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('record_id');
--> statement-breakpoint
CREATE TRIGGER records_held_in_review BEFORE UPDATE ON api.records
  FOR EACH ROW WHEN (OLD.title IS DISTINCT FROM NEW.title OR OLD.properties IS DISTINCT FROM NEW.properties OR OLD.tags IS DISTINCT FROM NEW.tags)
  EXECUTE FUNCTION internal.refuse_edit_in_open_review('id');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION internal.record_revision_signature(p_submission uuid, p_actor text, p_session text, p_meaning text, p_confirmation text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE s api.review_submissions; r api.revisions; sig api.signatures; n text; project uuid;
BEGIN
  SELECT * INTO STRICT s FROM api.review_submissions WHERE id=p_submission;
  SELECT * INTO STRICT r FROM api.revisions WHERE id=s.revision_id;
  IF r.integrity_digest IS DISTINCT FROM internal.revision_integrity_digest(r.canonical_snapshot) THEN
    RAISE EXCEPTION 'revision integrity digest mismatch' USING ERRCODE='SB001';
  END IF;
  -- The author's own signature is made inside submission, before the server can work the numbers
  -- out from the frozen sheet; every later signature needs them stored first.
  IF p_meaning IS DISTINCT FROM 'authored' AND internal.revision_missing_analysis_numbers(r.id) IS NOT NULL THEN
    RAISE EXCEPTION 'The numbers for the analyses in this review are not recorded yet. Open the review in the app, or POST /api/revision-analysis-results with this revision, then sign again.' USING ERRCODE='SB094';
  END IF;
  -- What is signed is the submitted version. If the live notebook has moved
  -- since, whatever the reason, the signature would cover words nobody reviewed.
  IF p_meaning IS DISTINCT FROM 'authored'
     AND (SELECT locked_by_revision_id FROM api.records WHERE id=s.record_id) IS DISTINCT FROM r.id
     AND cardinality(internal.revision_live_differences(r.id)) > 0 THEN
    RAISE EXCEPTION 'This notebook was changed after it was submitted (%). Ask the author to withdraw the submission and submit it again, so the version you sign is the one you read.', array_to_string(internal.revision_live_differences(r.id), ', ') USING ERRCODE='SB095';
  END IF;
  SELECT name INTO n FROM internal."user" WHERE id=p_actor;
  IF n IS NULL OR btrim(lower(p_confirmation)) IS DISTINCT FROM btrim(lower(n)) THEN
    RAISE EXCEPTION 'confirmation phrase does not match signer name' USING ERRCODE='SB009';
  END IF;
  INSERT INTO api.signatures(workspace_id,submission_id,revision_id,record_id,signature_meaning,
    assurance_level,revision_integrity_digest,signer_user_id,signer_name,signer_session_id,
    signer_role,auth_method,confirmation_phrase,signed_at,created_at)
    VALUES(s.workspace_id,s.id,r.id,s.record_id,p_meaning,'standard',r.integrity_digest,
      p_actor,n,p_session,'authenticated','password',p_confirmation,clock_timestamp(),clock_timestamp()) RETURNING * INTO sig;
  SELECT project_id INTO project FROM api.records WHERE id=s.record_id;
  PERFORM internal.emit_change_event(s.workspace_id,'signature',sig.id,'create',s.record_id,project,
    jsonb_build_object('signatureId',sig.id,'submissionId',s.id,'revisionId',r.id,
      'signerUserId',p_actor,'selfSignature',p_actor=s.submitted_by_user_id,'signatureMeaning',p_meaning,'assuranceLevel','standard','authMethod','password'));
  RETURN jsonb_build_object('signatureId',sig.id,'submissionId',s.id,'revisionId',r.id,
    'signatureMeaning',p_meaning,'assuranceLevel','standard','signedAt',sig.signed_at);
END $$;
--> statement-breakpoint
-- Table rows are written through this check.
CREATE OR REPLACE FUNCTION internal.assert_scientific_record_writable(p_table_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  writable boolean;
  v_locked timestamptz;
  v_record_id uuid;
BEGIN
 IF session_user<>'migrator' AND NOT EXISTS(SELECT 1 FROM internal.formula_row_capability capability JOIN api.scientific_tables scientific ON scientific.id=capability.table_id JOIN api.records record ON record.id=scientific.record_id CROSS JOIN LATERAL internal.project_permissions_for(record.project_id,capability.actor_user_id) permissions WHERE capability.tx=txid_current() AND capability.table_id=p_table_id AND permissions.can_edit) THEN PERFORM internal.assert_object_access('table',p_table_id,'edit'); END IF;
  SELECT true, r.locked_at, r.id INTO writable, v_locked, v_record_id
  FROM api.scientific_tables t JOIN api.records r ON r.id = t.record_id
  WHERE t.id = p_table_id AND r.archived_at IS NULL AND r.deleted_at IS NULL
  FOR UPDATE OF r;
  IF writable IS NOT TRUE THEN
    RAISE EXCEPTION 'owning record is not writable' USING ERRCODE = '42501';
  END IF;
  IF v_locked IS NOT NULL AND session_user <> 'migrator' THEN
    RAISE EXCEPTION 'record is locked' USING ERRCODE = 'SB011';
  END IF;
  IF current_setting('role', true) NOT IN ('none', '') AND internal.record_in_open_review(v_record_id) THEN
    RAISE EXCEPTION 'This notebook is waiting for review, so it can''t be changed. Withdraw the submission to edit it, or wait for the reviewer''s decision.'
      USING ERRCODE = 'SB096';
  END IF;
END;
$$;
--> statement-breakpoint
-- For an admin: which reviewed notebooks no longer match the version that was
-- submitted. Reads only; it never changes a record or a signature.
CREATE FUNCTION api.reviewed_records_that_moved() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE
  v_ws uuid := api.current_workspace_id();
  v_rows jsonb;
BEGIN
  IF v_ws IS NULL OR NOT api.has_capability(v_ws, 'workspace.admin') THEN
    RAISE EXCEPTION 'workspace admin required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'record_id', m.record_id,
      'identifier', r.identifier,
      'title', r.title,
      'state', m.state,
      'revision_id', m.revision_id,
      'differences', to_jsonb(m.differences)
    ) ORDER BY r.identifier), '[]'::jsonb)
    INTO v_rows
  FROM internal.reviewed_records_that_moved() m
  JOIN api.records r ON r.id = m.record_id
  WHERE m.workspace_id = v_ws;

  RETURN jsonb_build_object('count', jsonb_array_length(v_rows), 'records', v_rows);
END $$;
--> statement-breakpoint
ALTER FUNCTION api.reviewed_records_that_moved() OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION api.reviewed_records_that_moved() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION api.reviewed_records_that_moved() TO authenticated, api_client;
--> statement-breakpoint
COMMENT ON FUNCTION api.reviewed_records_that_moved() IS 'Admin read: reviewed notebooks (waiting for a decision, or approved) whose live content no longer matches the submitted version, with which parts differ. Changes nothing.';

--> statement-breakpoint
INSERT INTO internal.pipeline_actions (operation, definition) VALUES
  ('reviewed_records_that_moved', '{"operation":"reviewed_records_that_moved","rpc":"reviewed_records_that_moved","label":"Find reviewed notebooks that changed after submission","description":"Needs workspace admin. Lists each notebook whose submission is waiting for a decision, or was approved, and whose live content (title and details, blocks, links, sheets, tables, formulas) no longer matches the version that was submitted. Returns `{ count, records }`: each record has `record_id`, `identifier`, `title`, `state` (`submitted` or `approved`), `revision_id` and `differences`, the parts that differ in plain words. A notebook waiting for review is now held still, and signing is refused when the live notebook has moved (error `SB095`), so a record listed here was changed before that rule or by a path it does not cover. Changes nothing: no record, signature or revision is touched.","arguments":[]}'::jsonb)
ON CONFLICT (operation) DO UPDATE SET definition = EXCLUDED.definition;
