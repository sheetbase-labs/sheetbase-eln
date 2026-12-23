-- Signing a review needs the stored numbers of its sheet analyses.
-- Analysis blocks that carry their own sheet settings and have no stored numbers yet.
CREATE FUNCTION internal.revision_missing_analysis_numbers(p_revision uuid) RETURNS uuid[]
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  SELECT array_agg((b->>'id')::uuid)
    FROM api.revisions r,
         jsonb_array_elements(coalesce(r.canonical_snapshot->'blocks', '[]'::jsonb)) b
   WHERE r.id = p_revision
     AND b->>'type' = 'analysis'
     AND jsonb_typeof(b->'payload'->'definitionSnapshot') = 'object'
     AND NOT EXISTS (
       SELECT 1 FROM api.revision_analysis_results x
        WHERE x.revision_id = r.id AND x.block_id = (b->>'id')::uuid
     );
$$;
--> statement-breakpoint
ALTER FUNCTION internal.revision_missing_analysis_numbers(uuid) OWNER TO migrator;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.revision_missing_analysis_numbers(uuid) FROM PUBLIC;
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
